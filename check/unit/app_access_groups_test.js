/* 区分（総務・事務・施設・訪問・通所・調理）ごとの「使えるアプリ」と、使えないボタンをメニューに出さない決まりの試験（2026-12-29 本人指示）
   実行: node check/unit/app_access_groups_test.js
   守ること:
     1 区分は段と合う時だけ効く（総務・事務＝事務所、施設・訪問・通所・調理＝現場）。合わない区分は無いものとして扱う
     2 順は 管理者 → その人だけの決まり → 区分の決まり → 段の決まり → 既定。区分を渡さない時の答えは前と同じ
     3 メニューのボタン: 確かめのあるアプリは開く時の確かめと同じ答え。同じファイル名の ? つきのボタンは同じアプリ。
       確かめの無いアプリは その人 → 区分 → 段 → 出す。管理者・役割の分からない時は何も隠さない
     4 メニュー（su-menu.js）: 控えの acc（使えないボタンのリンク先）を事務所・現場の時だけ隠す。「使い方・困った時」は隠さない。
       形の違う値は捨てる。管理者には効かない。acc が無い設定は前と同じ形のまま
     5 アプリの使える人の画面は、区分の一覧と計算を su-app-gate.js から読み、保存は ver 2・innerHTML を使わない
   通信なし・架空データ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

function load(file) {
  const sb = { console, document: { currentScript: null, getElementById: () => null, addEventListener() {}, querySelectorAll: () => [] }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { href: 'https://example.com/index.html', pathname: '/index.html', search: '', hash: '' }, setTimeout, clearTimeout, Promise, JSON };
  sb.window = sb; sb.self = sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sb);
  return sb;
}
const G = load('su-app-gate.js').SUAppGate;
const M = load('su-menu.js').SUMenu;
const A = G.APPS.find((a) => !a.op && a.def.office === true && a.def.field === false);   // 事務所は開ける・現場は開けないアプリ
const K = A.key;

console.log('\n— 1 区分と段 —');
t('1a 区分は6つ', G.GROUPS.map((g) => g.key).join() === 'soumu,jimu,shisetsu,houmon,tsusho,chori', G.GROUPS.map((g) => g.key));
t('1b 総務・事務は事務所の段', G.grpOk('soumu', 'office') && G.grpOk('jimu', 'office') && !G.grpOk('soumu', 'field'));
t('1c 施設・訪問・通所・調理は現場の段', ['shisetsu', 'houmon', 'tsusho', 'chori'].every((g) => G.grpOk(g, 'field') && !G.grpOk(g, 'office')));
t('1d 知らない区分・管理者には効かない', !G.grpOk('x', 'office') && !G.grpOk('soumu', 'admin') && !G.grpOk(null, 'field'));

console.log('\n— 2 判定の順 —');
t('2a 区分を渡さない時は前と同じ（既定）', G.effective(K, 'office').allow === true && G.effective(K, 'office').src === 'default');
t('2b 区分の決まりが段の決まりより先', G.effective(K, 'office', { [K]: { office: true } }, null, 'jimu', { [K]: { jimu: false } }).allow === false);
t('2c 区分の決まりの src は grp', G.effective(K, 'office', null, null, 'jimu', { [K]: { jimu: false } }).src === 'grp');
t('2d その人だけの決まりが区分より先', G.effective(K, 'office', null, { [K]: true }, 'jimu', { [K]: { jimu: false } }).allow === true);
t('2e ほかの区分の決まりは効かない', G.effective(K, 'office', null, null, 'soumu', { [K]: { jimu: false } }).allow === true);
t('2f 段と合わない区分の決まりは効かない', G.effective(K, 'office', null, null, 'shisetsu', { [K]: { shisetsu: false } }).allow === true);
t('2g 管理者は常に開ける', G.effective(K, 'admin', { [K]: { office: false } }, { [K]: false }, 'jimu', { [K]: { jimu: false } }).allow === true);
t('2h 役割が分からない時は開けない', G.effective(K, 'pending', null, null, 'jimu', { [K]: { jimu: true } }).allow === false);

console.log('\n— 3 メニューのボタン —');
t('3a 確かめのあるアプリのボタンは開く時と同じ答え', G.tileAllowed(A.href, 'field', {}).allow === false && G.tileAllowed(A.href, 'office', {}).allow === true);
t('3b 同じファイル名の ? つきのボタンは同じアプリ', (G.appOfHref(A.href + '?view=x') || {}).key === K);
t('3c https のボタン・知らない画面は確かめの無いアプリ', G.appOfHref('https://example.com/' + A.href) === null && G.appOfHref('mihon-nai.html') === null);
t('3d 確かめの無いアプリは決まりが無ければ出す', G.tileAllowed('mihon-nai.html', 'field', {}).allow === true);
t('3e 段の決まりで隠す', G.tileAllowed('mihon-nai.html', 'field', { grpRules: { 'mihon-nai.html': { field: false } } }).allow === false);
t('3f 区分の決まりが段より先', G.tileAllowed('mihon-nai.html', 'field', { grp: 'chori', grpRules: { 'mihon-nai.html': { field: false, chori: true } } }).allow === true);
t('3g その人だけの決まりが区分より先', G.tileAllowed('mihon-nai.html', 'field', { grp: 'chori', mine: { 'mihon-nai.html': false }, grpRules: { 'mihon-nai.html': { chori: true } } }).allow === false);
t('3h 管理者・役割の分からない時は何も隠さない', G.hiddenHrefs([A.href, 'mihon-nai.html'], 'admin', {}).length === 0 && G.hiddenHrefs([A.href], 'pending', {}).length === 0 && G.hiddenHrefs([A.href], null, {}).length === 0);
t('3i 隠す一覧は使えないボタンだけ・重ねない', G.hiddenHrefs([A.href, A.href, 'mihon-nai.html'], 'field', {}).join() === A.href);

console.log('\n— 4 メニューの控え —');
const def = { sections: [{ key: 'mihon', title: '見本', tiles: [{ href: 'a.html', nm: 'A' }, { href: 'b.html', nm: 'B' }, { href: 'help.html', nm: '使い方・困った時' }] }] };
const cfg = M.withAcc(M.clean({ ver: 1 }), ['b.html', 'help.html']);
const hrefs = (role, c) => M.arrange(def, c, role).sections.reduce((o, s) => o.concat(s.tiles.map((x) => x.href)), []);
t('4a 事務所・現場では使えないボタンを出さない', hrefs('office', cfg).join() === 'a.html,help.html' && hrefs('field', cfg).join() === 'a.html,help.html', hrefs('office', cfg));
t('4b 「使い方・困った時」は隠さない', hrefs('field', cfg).indexOf('help.html') >= 0);
t('4c 管理者・役割なしには効かない', hrefs('admin', cfg).length === 3 && hrefs(null, cfg).length === 3);
t('4d 元の定義を書き換えない', def.sections[0].tiles.length === 3);
t('4e 形の違う値は捨てる', JSON.stringify(M.clean({ ver: 1, acc: ['a.html', 5, 'java script:1', '<x>'] }).acc) === '["a.html"]', M.clean({ ver: 1, acc: ['a.html', 5, '<x>'] }).acc);
t('4f acc が無い設定は鍵を持たない（前と同じ形）', !('acc' in M.clean({ ver: 1 })) && !('acc' in M.withAcc(M.clean({ ver: 1 }), [])));
t('4g 設定が無くても隠せる', hrefs('field', M.withAcc(null, ['a.html'])).indexOf('a.html') < 0);

console.log('\n— 5 アプリの使える人の画面 —');
const AA = fs.readFileSync(path.join(ROOT, 'app-access.js'), 'utf8');
t('5a 区分の一覧と計算は su-app-gate.js から読む', /G\.GROUPS/.test(AA) && /G\.tileAllowed\(/.test(AA) && /G\.effective\(/.test(AA) && !/soumu|shisetsu/.test(AA));
t('5b 保存は ver 2', /var o = \{ ver: 2 \}/.test(AA));
t('5c innerHTML を使わない・console に出さない', !/innerHTML|insertAdjacentHTML|console\./.test(AA));
t('5d 端末に残さない', !/localStorage|sessionStorage/.test(AA));
t('5e 自分の行は変えられない・Google なしは現場だけ', /if \(isMe \|\| !canWrite \|\| busy\) s\.disabled = true/.test(AA) && /p\.role !== 'field' && noMail\(a\.email\)/.test(AA) && /p\.role === 'admin' && a\.allow_password/.test(AA));
const SM = fs.readFileSync(path.join(ROOT, 'su-menu.js'), 'utf8');
const HT = fs.readFileSync(path.join(ROOT, 'app-access.html'), 'utf8');
const ver = (SM.match(/GATE_SRC = 'su-app-gate\.js\?v=([0-9.-]+)'/) || [])[1];
t('5f メニューが後から読む確かめの部品の版は、画面の版と同じ', !!ver && HT.indexOf('su-app-gate.js?v=' + ver + '"') > 0, ver);

/* 6 軽い確かめ（第2段・2026-12-29）: 確かめを持たない画面は、ログインしている人に「出さない」と決まっている時だけ覆う */
const OKS = { status: 'ok', role: 'field' };
const mineOf = (role, extra) => Object.assign({ role, rules: null, mine: null, grp: null, grpRules: null }, extra || {});
const H = 'care-schedule.html';
t('6a 決まりが無ければ覆わない', G.softDecide(H, true, OKS, mineOf('field')).block === false);
t('6b 区分で「―」なら覆う（理由は役割の決まり）', (() => { const d = G.softDecide(H, true, OKS, mineOf('field', { grp: 'chori', grpRules: { [H]: { chori: false } } })); return d.block === true && d.why === 'role' && d.role === 'field' && d.src === 'grp'; })());
t('6c 段で「―」でも、その人だけ「使える」なら覆わない', G.softDecide(H, true, OKS, mineOf('field', { grpRules: { [H]: { field: false } }, mine: { [H]: true } })).block === false);
t('6d ログインしていない端末は覆わない', G.softDecide(H, false, null, mineOf('field', { grpRules: { [H]: { field: false } } })).block === false);
t('6e 確かめられない・決まりを読めない時は覆わない', G.softDecide(H, true, { status: 'error' }, mineOf('field', { grpRules: { [H]: { field: false } } })).block === false
  && G.softDecide(H, true, OKS, { error: true }).block === false && G.softDecide(H, true, OKS, { missing: true }).block === false && G.softDecide(H, true, OKS, null).block === false);
t('6f 管理者は覆わない', G.softDecide(H, true, { status: 'ok', role: 'admin' }, mineOf('admin', { grpRules: { [H]: { office: false, field: false } } })).block === false);
t('6g 表に無い画面は覆わない', G.softDecide('shift-app.html', true, OKS, mineOf('field', { grpRules: { 'shift-app.html': { field: false } } })).block === false);
t('6h 6桁の前の管理者は覆わない', G.softDecide(H, true, { status: 'mfa_verify' }, mineOf('office', { grpRules: { [H]: { office: false } } })).block === false);
const MENU = JSON.parse((fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/<script[^>]*id="menuDef"[^>]*>([\s\S]*?)<\/script>/) || [])[1]);
const TILES = [].concat.apply([], (MENU.sections || MENU).map((x) => (x.tiles || x.items || []).map((y) => y.href)));
Object.keys(G.SOFT).forEach((pg) => {
  const a = G.SOFT[pg], html = fs.readFileSync(path.join(ROOT, pg), 'utf8');
  t('6i ' + pg + ': 読み込みの行に印があり、リンク先はメニューのボタンにある・確かめのあるアプリと重ならない',
    new RegExp('<script src="su-app-gate\\.js\\?v=' + ver.replace(/\./g, '\\.') + '" data-soft="' + pg.replace(/\./g, '\\.') + '"></script>').test(html)
    && TILES.indexOf(a.href) >= 0 && !G.appOfHref(a.href) && !/SUAppGate\.run\(/.test(html));
});
const GS = fs.readFileSync(path.join(ROOT, 'su-app-gate.js'), 'utf8');
t('6j 軽い確かめは失敗しても覆わない（例外は外に出さない）', /\.catch\(function \(\) \{ return \{ block: false \}; \}\)/.test(GS));
t('6l 開いている窓がある間は覆わない・入力の後は案内を出す', /querySelector\('dialog\[open\]'\)/.test(GS) && /d\.dirty = touched/.test(GS));
t('6k 設定の画面は、軽い確かめのある行に「メニューに出すかだけ」を付けない', /!\(G\.softOfHref && G\.softOfHref\(row\.href\)\)\) tags\.push\('メニューに出すかだけ'\)/.test(AA));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
