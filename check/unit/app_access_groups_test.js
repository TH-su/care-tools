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
  sb.window = sb; sb.self = sb; sb.URL = URL;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sb);
  return sb;
}
const G = load('su-app-gate.js').SUAppGate;
const M = load('su-menu.js').SUMenu;
const A = G.APPS.find((a) => !a.op && a.def.office === true && a.def.field === false);   // 事務所は開ける・現場は開けないアプリ
const K = A.key;

console.log('\n— 1 区分と段 —');
t('1a 区分は6つ（増やさない）', G.GROUPS.map((g) => g.key).join() === 'soumu,jimu,shisetsu,houmon,tsusho,chori', G.GROUPS.map((g) => g.key));
t('1b 総務・事務は事務所の段', G.grpOk('soumu', 'office') && G.grpOk('jimu', 'office') && !G.grpOk('soumu', 'field'));
t('1c 施設・調理は現場の段だけ', ['shisetsu', 'chori'].every((g) => G.grpOk(g, 'field') && !G.grpOk(g, 'office')));
t('1e 訪問・通所は事務所の人にも現場の人にも付く（管理者には効かない）', ['houmon', 'tsusho'].every((g) => G.grpOk(g, 'office') && G.grpOk(g, 'field') && !G.grpOk(g, 'admin') && !G.grpOk(g, 'pending')));
t('1f 事務所の段の訪問の人に、訪問の「―」が効く', G.effective(K, 'office', null, null, 'houmon', { [K]: { houmon: false } }).allow === false && G.effective(K, 'office', null, null, 'houmon', { [K]: { houmon: false } }).src === 'grp');
t('1g 訪問の「使える」は、現場の人に開けないアプリを現場の人に開けない（事務所の人には効く）',
  G.effective('staff-master', 'field', null, null, 'houmon', { 'staff-master': { houmon: true } }).allow === false
  && G.effective('staff-master', 'office', { 'staff-master': { office: false } }, null, 'houmon', { 'staff-master': { houmon: true } }).allow === true);
t('1h 現場に開けるアプリでは、区分の「使える」「―」が現場の人に今までどおり効く', (() => {
  const B = G.APPS.find((a) => !a.op && a.def.field === true); if (!B) return true;
  return G.effective(B.key, 'field', { [B.key]: { field: false } }, null, 'tsusho', { [B.key]: { tsusho: true } }).allow === true
    && G.effective(B.key, 'field', null, null, 'tsusho', { [B.key]: { tsusho: false } }).allow === false;
})());
t('1i 入居者マスタは、現場の区分（施設・訪問）の「使える」で今までどおり現場の人に開ける', ['shisetsu', 'houmon'].every((g) => G.effective('resident-master', 'field', null, null, g, { 'resident-master': { [g]: true } }).allow === true));
t('1j 現場に開けないほかのアプリは、施設・調理の「使える」でも現場の人に開けない', G.APPS.filter((a) => !a.def.field && !a.fieldGrant).every((a) => G.effective(a.key, 'field', null, null, 'shisetsu', { [a.key]: { shisetsu: true } }).allow === false));
t('1k fieldGrant は入居者マスタだけ', G.APPS.filter((a) => a.fieldGrant).map((a) => a.key).join() === 'resident-master');
// 区分の付け忘れの守り（本人指示 2026-12-30）
const NG = { 'care-schedule.html': { shisetsu: false, chori: false }, 'accident-report': { chori: false }, 'weight-record.html': { soumu: false } };
t('1l 区分の無い現場の人には、現場の区分のどれかが「―」と決めたボタンを出さない', G.tileAllowed('care-schedule.html', 'field', { grpRules: NG }).allow === false && G.tileAllowed('care-schedule.html', 'field', { grpRules: NG }).src === 'nogrp');
t('1m 確かめのあるアプリも同じ（事故報告書）', G.effective('accident-report', 'field', null, null, null, NG).allow === false && G.effective('accident-report', 'field', null, null, null, NG).src === 'nogrp');
t('1n 区分の付いた現場の人には当てない（施設の人は事故報告書を開ける）', G.effective('accident-report', 'field', null, null, 'shisetsu', NG).allow === true);
t('1o 事務所の段の区分の無い人には当てない（管理者の6桁の前を締め出さない）', G.tileAllowed('care-schedule.html', 'office', { grpRules: NG }).allow === true && G.effective('accident-report', 'office', null, null, null, NG).allow === true);
t('1p その人だけの決まり・段の決まりの「使える」は守りより先に効く', G.effective('accident-report', 'field', null, { 'accident-report': true }, null, NG).allow === true && G.effective('accident-report', 'field', { 'accident-report': { field: true } }, null, null, NG).allow === true && G.tileAllowed('care-schedule.html', 'field', { grpRules: { 'care-schedule.html': { shisetsu: false, field: true } } }).allow === true);
t('1q 事務所だけの区分（総務・事務）の「―」と、決まりの無い物は守りに数えない', G.tileAllowed('weight-record.html', 'field', { grpRules: NG }).allow === true && G.tileAllowed('facesheet.html', 'field', { grpRules: NG }).allow === true);
t('1r 訪問・通所の「―」でも守りが起き、現場の人に付いた事務所の区分（総務）は区分なしに数える', G.tileAllowed('x.html', 'field', { grpRules: { 'x.html': { houmon: false } } }).src === 'nogrp' && G.tileAllowed('care-schedule.html', 'field', { grp: 'soumu', grpRules: NG }).src === 'nogrp');
t('1s 現場には元から開けないアプリは守りでなく既定のまま（覆いの文を変えない）', G.effective('staff-master', 'field', null, null, null, { 'staff-master': { shisetsu: false } }).src === 'default');
t('1t その人だけの「―」・段の「―」は今までどおり先に効く', G.effective('accident-report', 'field', null, { 'accident-report': false }, null, NG).src === 'acct' && G.effective('accident-report', 'field', { 'accident-report': { field: false } }, null, null, NG).src === 'role');
t('1u メニューで隠す一覧にも守りが効く（現場・区分なし）／事務所では隠さない', G.hiddenHrefs(['care-schedule.html', 'facesheet.html'], 'field', { grpRules: NG }).join() === 'care-schedule.html' && G.hiddenHrefs(['care-schedule.html'], 'office', { grpRules: NG }).length === 0);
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

console.log('\n— 2の2 給与は管理者と総務だけに固定（本人指示 2026-12-31・統合 0287）—');
{
  const all = { payroll: { soumu: false, jimu: true, houmon: true, tsusho: true, shisetsu: true, chori: true } }, on = { payroll: { office: true, field: true } };
  const pay = (role, grp, mine) => G.effective('payroll', role, on, mine === undefined ? { payroll: true } : mine, grp, all).allow;
  t('p1 管理者は開ける・総務は、残っている「―」や人ごとの決まりがあっても開ける', pay('admin') && pay('office', 'soumu') && pay('office', 'soumu', { payroll: false }));
  t('p2 事務・訪問・通所・区分なし・知らない区分は、どの決まりで「使える」にしても開けない', ['jimu', 'houmon', 'tsusho', null, undefined, 'x', 'SOUMU'].every((g) => !pay('office', g)));
  t('p3 現場の段は、総務の区分が残っていても開けない', ['soumu', 'shisetsu', 'chori', 'houmon', null].every((g) => !pay('field', g)));
  const st = { status: 'ok', role: 'office' }, ans = (o) => Object.assign({ role: 'office', rules: on, mine: { payroll: true }, grp: null, grpRules: all }, o);
  t('p4 開く前の確かめ: 総務だけ通す・決まりを読めない・答えの関数が無い・段の答えが現場なら開けない', G.decide('payroll', true, st, ans({ grp: 'soumu' })).allow === true
    && !G.decide('payroll', true, st, ans({ grp: 'jimu' })).allow && !G.decide('payroll', true, st, { error: true }).allow && !G.decide('payroll', true, st, { missing: true }).allow
    && !G.decide('payroll', true, st, ans({ role: 'field', grp: 'soumu' })).allow);
  t('p5 管理者の6桁の前は開けず、2段階認証へ案内する', (() => { const d = G.decide('payroll', true, { status: 'mfa_verify' }, ans({})); return !d.allow && d.why === 'mfa'; })());
  t('p6 固定のアプリは給与だけ', G.APPS.filter((a) => a.onlyGrp).map((a) => a.key).join() === 'payroll');
  t('p7 メニューに出してよい一覧（grantHrefs）は総務の時だけ給与・管理者と現場とほかの区分は空', G.grantHrefs('office', { grp: 'soumu' }).join() === 'payroll.html'
    && [['office', 'jimu'], ['office', null], ['field', 'soumu'], ['admin', null], ['pending', 'soumu']].every((x) => G.grantHrefs(x[0], { grp: x[1], mine: { payroll: true }, grpRules: all }).length === 0) && G.grantHrefs('office', null).length === 0);
  const def = JSON.parse(/<script type="application\/json" id="menuDef">([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'))[1]);
  const has = (cfg, role, h) => M.view(def, cfg, role).sections.some((s) => s.tiles.some((x) => x.href === (h || 'payroll.html')));
  const g = M.withAcc(null, [], ['payroll.html']);
  t('p8 メニュー: 総務と確かめられた事務所の人には給与が出る・印が無い（読めない）時と、現場・ログインなし・役割の分からない間は出ない', has(g, 'office') && has(null, 'admin')
    && !has(null, 'office') && !has({ ver: 1 }, 'office') && !has(g, 'field') && !has(g, null) && !has(g, 'pending'));
  t('p9 印があっても採用管理は出ない・控えの印に採用管理を書いても出ない', !has(g, 'office', 'ats.html') && !has({ ver: 1, grant: ['ats.html'] }, 'office', 'ats.html'));
  t('p10 足したタイル（payroll.html#a）は総務にも出ない・形の違う印は捨てる', !has({ ver: 1, grant: ['payroll.html', 'payroll.html#a'], add: [{ href: 'payroll.html#a', nm: '別口', sec: 'sec-resident' }] }, 'office', 'payroll.html#a')
    && !('grant' in M.clean({ ver: 1, grant: 'payroll.html' })) && !('grant' in M.clean({ ver: 1, grant: [1, null] })));
  t('p12 印は端末に残さない（控えに書かず、控えにあっても読まない）', (() => {
    const src = fs.readFileSync(path.join(ROOT, 'su-menu.js'), 'utf8');
    return /function writeCache\(role, config\) \{\s*if \(config && config\.grant\) \{ config = copy\(config\); delete config\.grant; \}/.test(src) && /if \(cfg\) delete cfg\.grant;/.test(src);
  })());
  t('p11 印は数え直すたびに置き換わる（前の人の分が残らない）', !('grant' in M.withAcc(g, [], [])) && !('grant' in (M.withAcc(g, null) || {})));
}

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
t('5e 自分の行は変えられない・Google なしは現場だけ', /if \(isMe \|\| !canWrite \|\| busy\) s\.disabled = true/.test(AA) && /p\.role !== 'field' && p\.role !== 'any' && noMail\(a\.email\)/.test(AA) && /p\.role === 'admin' && a\.allow_password/.test(AA));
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
t('6g 表に無い画面は覆わない', G.softDecide('help.html', true, OKS, mineOf('field', { grpRules: { 'help.html': { field: false } } })).block === false);
t('6h 6桁の前の管理者は覆わない', G.softDecide(H, true, { status: 'mfa_verify' }, mineOf('office', { grpRules: { [H]: { office: false } } })).block === false);
const MENU = JSON.parse((fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/<script[^>]*id="menuDef"[^>]*>([\s\S]*?)<\/script>/) || [])[1]);
const TILES = [].concat.apply([], (MENU.sections || MENU).map((x) => (x.tiles || x.items || []).map((y) => y.href)));
/* 読み込みの行をこのリポジトリに書かない画面: 別の正本から配る3画面（正本に書く・配るまでは行が無い）と、別のリポジトリのアプリ */
const ELSEWHERE = ['shift-app.html', 'work-schedule.html', 'shift-analyzer.html'];
Object.keys(G.SOFT).forEach((pg) => {
  const a = G.SOFT[pg];
  if (/^https:/.test(pg) || ELSEWHERE.indexOf(pg) >= 0) {
    t('6i ' + pg + ': リンク先はメニューのボタンにある・確かめのあるアプリと重ならない', TILES.indexOf(a.href) >= 0 && !G.appOfHref(a.href) && G.softOfHref(a.href) === a);
    return;
  }
  const html = fs.readFileSync(path.join(ROOT, pg), 'utf8');
  t('6i ' + pg + ': 読み込みの行に印があり、リンク先はメニューのボタンにある・確かめのあるアプリと重ならない',
    new RegExp('<script src="su-app-gate\\.js\\?v=' + ver.replace(/\./g, '\\.') + '" data-soft="' + pg.replace(/\./g, '\\.') + '"></script>').test(html)
    && TILES.indexOf(a.href) >= 0 && !G.appOfHref(a.href) && !/SUAppGate\.run\(/.test(html));
});
const GS = fs.readFileSync(path.join(ROOT, 'su-app-gate.js'), 'utf8');
t('6j 軽い確かめは失敗しても覆わない（例外は外に出さない）', /\.catch\(function \(\) \{ return \{ block: false \}; \}\)/.test(GS));
t('6l 開いている窓がある間は覆わない・入力の後は案内を出す', /querySelector\('dialog\[open\]'\)/.test(GS) && /d\.dirty = touched/.test(GS));
t('6m 別のフォルダのアプリから読まれた時だけ、置き場を care-tools のフォルダにする',
  G.baseOf('https://x.example/care-tools/su-app-gate.js?v=1', 'https://x.example/care-log/') === 'https://x.example/care-tools/'
  && G.baseOf('https://x.example/care-tools/su-app-gate.js', 'https://x.example/care-tools/weight-record.html') === ''
  && G.baseOf('https://evil.example/care-tools/su-app-gate.js', 'https://x.example/care-log/') === '');
t('6n 今の画面の表の鍵: care-tools はファイル名・別のフォルダはメニューのリンク先・表に無い画面は無し',
  G.softKeyOf('https://x.example/care-tools/shift-app.html?a=1', '') === 'shift-app.html'
  && G.softKeyOf('https://x.example/care-tools/help.html', '') === null
  && G.softKeyOf('https://x.example/care-log/#/record/daycare', 'https://x.example/care-tools/') === 'https://th-su.github.io/care-log/'
  && G.softKeyOf('https://x.example/kitchen-app/index.html', 'https://x.example/care-tools/') === 'https://th-su.github.io/kitchen-app/'
  && G.softKeyOf('https://x.example/haiben-record/haiben-record.html', 'https://x.example/care-tools/') === 'https://th-su.github.io/haiben-record/haiben-record.html'
  && G.softKeyOf('https://x.example/haiben-record/weight-record.html', 'https://x.example/care-tools/') === null);
const AU = fs.readFileSync(path.join(ROOT, 'su-auth.js'), 'utf8'), AN = fs.readFileSync(path.join(ROOT, 'su-appnav.js'), 'utf8');
t('6o 別のフォルダの確かめの住所と公開用の鍵は su-auth.js と同じ・ログインの部品を足さない・控えを書かない',
  AU.indexOf((GS0 => (GS0.match(/var SB_URL = '([^']+)'/) || [])[1])(fs.readFileSync(path.join(ROOT, 'su-app-gate.js'), 'utf8'))) >= 0
  && AU.indexOf((GS0 => (GS0.match(/var SB_PUB = '([^']+)'/) || [])[1])(fs.readFileSync(path.join(ROOT, 'su-app-gate.js'), 'utf8'))) >= 0
  && /if \(BASE\) return softProbeOut\(href\);/.test(fs.readFileSync(path.join(ROOT, 'su-app-gate.js'), 'utf8'))
  && !/localStorage\.setItem|sessionStorage\.setItem/.test(fs.readFileSync(path.join(ROOT, 'su-app-gate.js'), 'utf8')));
t('6p 丸の部品は、確かめの行の無い画面でだけ確かめの部品を読み、同じ版を指す',
  new RegExp("var GATE_SRC = 'su-app-gate\\.js\\?v=" + ver.replace(/\./g, '\\.') + "'").test(AN) && /!menuOnly && !hasGate/.test(AN) && /softAuto\(BASE\)/.test(AN));
t('6q ケアログ: 「デイの記録」のボタンが出る人は覆わない・両方「―」の人だけ覆う',
  G.softDecide('https://th-su.github.io/care-log/', true, OKS, mineOf('field', { grp: 'tsusho', grpRules: { 'https://th-su.github.io/care-log/': { tsusho: false } } })).block === false
  && G.softDecide('https://th-su.github.io/care-log/', true, OKS, mineOf('field', { grp: 'chori', grpRules: { 'https://th-su.github.io/care-log/': { chori: false }, 'https://th-su.github.io/care-log/#/record/daycare': { chori: false } } })).block === true);
t('6r 別のフォルダのアプリは、そのアプリの控えだけを読む（厨房は厨房の控え）・6桁の前は確かめない',
  G.SOFT['https://th-su.github.io/kitchen-app/'].tk === 'kitchen-app-auth' && G.SOFT['https://th-su.github.io/care-log/'].tk === 'sb-jhbernqawjrzqwrmqrih-auth-token'
  && /tokenOf\(a0\.tk\)/.test(GS) && /pl\.aal !== 'aal2'\) return ''/.test(GS));
t('6k 設定の画面は、軽い確かめのある行に「メニューに出すかだけ」を付けない', /!\(G\.softOfHref && G\.softOfHref\(row\.href\)\)\) tags\.push\('メニューに出すかだけ'\)/.test(AA));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
