/* アプリの使える人の仕上げ（変更の記録・メニューの試し見・退職した方の端末・紙）の試験（2027-01-02 本人指示）
   実行: node check/unit/app_access_more_test.js
   守ること:
     1 変更の記録の1項目（種類|前|後|残り）を読む。形の違う項目は読まずに数える（作り話をしない）
     2 記録の1行を「どのアプリのどの区分を・どう変えたか」の文にする。今は無いアプリ・区分・人は、鍵やメールアドレスを出さずにそう書く
     3 「―」でデータの読み書きまで止まるアプリの印は、給与・勤怠管理・受診連絡の3つだけ
     4 メニューの試し見は、メニューが数えるのと同じ部品（su-app-gate.js・su-menu.js）で数える（区分の「―」・総務の給与・現場の段）
     5 紙の行: 氏名・メールアドレスを入れない・操作の許可は入れない・行の数で字の段を決める
     6 札の文は画面の部品とメニューの部品で同じ。0台・形の違う答えは出さない
     7 画面の部品: innerHTML・console・端末の控えを使わない／2回押しの形／管理者だけ／公開の許可・版・先読み
   通信なし・架空データ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const code = (f) => rd(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
function load(file) {
  const sb = { console, document: { currentScript: null, getElementById: () => null, addEventListener() {}, querySelectorAll: () => [] }, addEventListener() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { href: 'https://example.invalid/index.html', search: '' },
    setTimeout, clearTimeout };
  sb.window = sb; sb.self = sb; sb.URL = URL;
  vm.createContext(sb);
  vm.runInContext(rd(file), sb);
  return sb;
}
const C = require(path.join(ROOT, 'app-access-calc.js'));
const G = load('su-app-gate.js').SUAppGate;
const M = load('su-menu.js').SUMenu;

console.log('\n— 1 項目を読む —');
t('1a 段の決まり', JSON.stringify(C.parseField('role|t|f|office|kintai')) === JSON.stringify({ kind: 'role', before: true, after: false, col: 'office', key: 'kintai' }));
t('1b 区分の決まり（行の鍵がリンク先でも読む）', (() => { const d = C.parseField('grp|-|f|chori|weight-record.html?a=1'); return d && d.kind === 'grp' && d.before === null && d.after === false && d.col === 'chori' && d.key === 'weight-record.html?a=1'; })());
t('1c その人だけの決まり', (() => { const d = C.parseField('acct|f|-|payroll|mihon@example.invalid'); return d && d.kind === 'acct' && d.before === false && d.after === null && d.key === 'payroll' && d.email === 'mihon@example.invalid'; })());
t('1d 人の区分', (() => { const d = C.parseField('who|soumu|-|mihon@example.invalid'); return d && d.kind === 'who' && d.before === 'soumu' && d.after === null; })());
t('1e reset・same・more', C.parseField('reset').kind === 'reset' && C.parseField('same').kind === 'same' && C.parseField('more|412').n === 412);
t('1f 形の違う項目は読まない', [null, 1, '', 'role', 'role|x|f|office|kintai', 'role|t|f||kintai', 'role|t|f|office|', 'grp|t|f|chori', 'acct|t|f|k', 'who|soumu|-', 'more|0', 'more|abc', 'zzz|t|f|a|b', 'x'.repeat(601)]
  .every((f) => C.parseField(f) === null));

console.log('\n— 2 記録の文 —');
const NAMES = {
  app: (k) => ({ kintai: { nm: '勤怠管理', op: false }, 'yj-review': { nm: '薬の見直し', op: true }, 'weight-record.html': { nm: '体重管理', op: false } })[k] || null,
  col: (k) => ({ office: '事務所（区分なし）', chori: '調理', jimu: '事務' })[k] || '',
  person: (e) => (e === 'mihon@example.invalid' ? '見本 甲一' : ''),
  grp: (k) => ({ soumu: '総務', jimu: '事務' })[k] || ''
};
const D1 = C.describe({ kind: 'app_access_diff', fields: ['grp|t|f|chori|weight-record.html', 'role|-|f|office|kintai', 'acct|-|t|yj-review|mihon@example.invalid', 'who|soumu|jimu|mihon@example.invalid'] }, NAMES);
t('2a アプリと区分と前後を書く', D1.head === '保存' && D1.lines[0] === '「体重管理」の「調理」を 使える → ―' && D1.lines[1] === '「勤怠管理」の「事務所（区分なし）」を 決まりなし → ―', D1.lines);
t('2b その人だけの決まりは名前と、操作の許可は「押せる」で書く', D1.lines[2] === '見本 甲一 さんだけの決まり：「薬の見直し」を 決まりなし → 押せる', D1.lines[2]);
t('2c 区分の付け替え', D1.lines[3] === '見本 甲一 さんの区分を 総務 → 事務', D1.lines[3]);
const D2 = C.describe({ kind: 'app_access_diff', fields: ['role|t|f|office|nai-app', 'grp|t|f|nai|kintai', 'acct|t|f|kintai|inai@example.invalid', 'who|-|nai|inai@example.invalid', 'kowareta', 'more|400'] }, NAMES);
t('2d 今は無いアプリ・区分・人は、鍵やメールアドレスを出さない', D2.lines.length === 4 && !/nai-app|inai@|example\.invalid/.test(D2.lines.join('\n')) && /今の表に無いアプリ/.test(D2.lines[0]) && /今は無い区分/.test(D2.lines[1]) && /今は一覧に無い人/.test(D2.lines[2]), D2.lines);
t('2e 省いた数と読めない記録の数を添える', /ほか 400 か所/.test(D2.note) && /読めない記録 1 件/.test(D2.note), D2.note);
t('2f 全部を既定に戻した・変わった所なし', C.describe({ kind: 'app_access_diff', fields: ['reset', 'grp|f|-|chori|kintai'] }, NAMES).head === '全部を既定に戻した' && /変わった所はありません/.test(C.describe({ kind: 'app_access_diff', fields: ['same'] }, NAMES).note));
t('2g 前の仕組みの保存は「記録はありません」', (() => { const d = C.describe({ kind: 'app_access', fields: ['role', 'acct', 'grp', 'who'] }, NAMES); return d.lines.length === 0 && /変えた所の記録はありません/.test(d.note); })());
t('2h 端末の取り消しは台数だけ（氏名なし）', C.describe({ kind: 'kintai_self_device', n: 2, fields: ['revoked', 'retired'] }, NAMES).lines[0] === '退職した方の「自分の勤怠」の端末を 2台取り消しました。');
t('2i 知らない種類の行・形の違う行は出さない', C.describe({ kind: 'zzz' }, NAMES).head === '' && C.describe(null, NAMES).head === '');
t('2j 日時は日本時間', C.when('2027-01-01T15:05:00Z') === '1月2日 00:05' && C.when('x') === '' && C.when(null) === '');

console.log('\n— 3 データの読み書きまで止まるアプリ —');
t('3a 給与・勤怠管理・受診連絡の3つだけ', Object.keys(C.DB_STOP).sort().join() === 'hospital-visit,kintai,payroll' && C.dbStop('kintai') && !C.dbStop('staff-master') && !C.dbStop('constructor'));
t('3b 3つとも確かめのあるアプリの鍵', Object.keys(C.DB_STOP).every((k) => G.APPS.some((a) => a.key === k)));
t('3c 画面の表は、同じ決まりの行でない確かめのあるアプリの行にだけ印を付ける', /row\.app && !row\.same && window\.AACalc && window\.AACalc\.dbStop\(row\.app\.key\)/.test(code('app-access.js')));

console.log('\n— 4 メニューの試し見 —');
const DEF = JSON.parse(/<script type="application\/json" id="menuDef">([\s\S]*?)<\/script>/.exec(rd('index.html'))[1]);
const hrefs = (v) => [].concat(...v.map((s) => s.tiles.map((x) => x.href)));
const P0 = C.preview(G, M, DEF, null, { role: {}, grp: {} }, 'office', null);
t('4a 事務所の段: 事務所向けのボタンが出て、管理者だけのボタンは出ない', P0 && hrefs(P0).includes('staff-master.html') && !hrefs(P0).includes('ats.html') && !hrefs(P0).includes('payroll.html'), P0 && hrefs(P0).length);
t('4b 総務の区分にだけ給与が出る', hrefs(C.preview(G, M, DEF, null, {}, 'office', 'soumu')).includes('payroll.html') && !hrefs(C.preview(G, M, DEF, null, {}, 'office', 'jimu')).includes('payroll.html'));
const P1 = C.preview(G, M, DEF, null, { grp: { 'weight-record.html': { chori: false }, kintai: { jimu: false } } }, 'field', 'chori');
t('4c 区分の「―」のボタンは出ない・現場の段に事務所向けは出ない・使い方は必ず出る', !hrefs(P1).includes('weight-record.html') && !hrefs(P1).includes('staff-master.html') && hrefs(P1).includes('help.html'), hrefs(P1));
t('4d ほかの区分の人には効かない', hrefs(C.preview(G, M, DEF, null, { grp: { 'weight-record.html': { chori: false } } }, 'field', 'shisetsu')).includes('weight-record.html'));
t('4e 事務の「―」の勤怠管理は事務の人に出ない', !hrefs(C.preview(G, M, DEF, null, { grp: { kintai: { jimu: false } } }, 'office', 'jimu')).includes('kintai.html') && hrefs(C.preview(G, M, DEF, null, { grp: { kintai: { jimu: false } } }, 'office', 'soumu')).includes('kintai.html'));
t('4f メニューの設定の非表示も効く', !hrefs(C.preview(G, M, DEF, M.clean({ ver: 1, hide: { field: ['weight-record.html'] } }), {}, 'field', null)).includes('weight-record.html'));
t('4g メニューと同じ答え（隠すリンク先を本人の決まりから数えた時と同じ並び）', (() => {
  const acc = { rules: {}, mine: null, grp: 'chori', grpRules: { 'weight-record.html': { chori: false } } };
  const all = []; DEF.sections.forEach((s) => s.tiles.forEach((x) => all.push(x.href)));
  const v = M.view(DEF, M.withAcc(null, G.hiddenHrefs(all, 'field', acc).filter((h) => !M.KEEP[h]), G.grantHrefs('field', acc)), 'field', null, null);
  const want = [].concat(...v.sections.map((s) => s.tiles.map((x) => x.href)));
  return JSON.stringify(want) === JSON.stringify(hrefs(C.preview(G, M, DEF, null, { grp: acc.grpRules }, 'field', 'chori')));
})());
t('4h 数えられない時は null（管理者・定義なし・部品なし）', C.preview(G, M, DEF, null, {}, 'admin', null) === null && C.preview(G, M, null, null, {}, 'office', null) === null && C.preview(null, M, DEF, null, {}, 'office', null) === null);
t('4i 区分とボタンの名前の {{…}} は外して出す', !/\{\{/.test(JSON.stringify(P0)) && /\{\{/.test(JSON.stringify(DEF)));

console.log('\n— 5 紙の行 —');
const SECS = [{ title: '職員', rows: [
  { nm: '勤怠管理', key: 'kintai', app: { key: 'kintai' }, same: null },
  { nm: '誕生日一覧', key: 'resident-master', app: { key: 'resident-master' }, same: '入居者マスタ' },
  { nm: '薬の見直し', key: 'yj-review', app: { key: 'yj-review', op: true }, same: null },
  { nm: '体重管理', key: 'weight-record.html', app: null, same: null }] }, { title: '空', rows: [{ nm: '押すだけ', key: 'op2', app: { key: 'op2', op: true }, same: null }] }];
const COLS = [{ id: 'office', nm: '事務所', grp: null }, { id: 'soumu', nm: '総務', grp: 'soumu' }];
const SH = C.sheet(SECS, COLS, (r, c) => (r.key === 'kintai' && c.id === 'office' ? '―' : '使える'));
t('5a 列の名前（区分なしを添える）', SH.cols.join() === '事務所（区分なし）,総務');
t('5b 操作の許可の行は入れず、行の無くなった区分は出さない', SH.groups.length === 1 && SH.groups[0].rows.map((r) => r.nm).join() === '勤怠管理,誕生日一覧,体重管理');
t('5c ○と―・データまで止まるアプリの印・同じ決まりの行', SH.groups[0].rows[0].cells.join() === '―,○' && SH.groups[0].rows[0].stop === true && SH.groups[0].rows[2].stop === false && SH.groups[0].rows[1].same === '入居者マスタ' && SH.groups[0].rows[1].cells.length === 0);
t('5d 行の数（区分の見出しを含む）', SH.n === 4);
t('5e 字の段は行が増えるほど小さく', C.sheetSize(34) === 0 && C.sheetSize(35) === 1 && C.sheetSize(42) === 1 && C.sheetSize(43) === 2 && C.sheetSize(53) === 3);
const MORE = code('app-access-more.js'), HTML = rd('app-access.html'), CSS = rd('app-access.css');
t('5f 紙に氏名・メールアドレスを入れない（紙を作る所は表の行と列だけを読む）', (() => { const f = /function fillSheet\(\) \{[\s\S]*?\n  \}/.exec(MORE)[0]; return !/accounts|email|label|\.by\b/.test(f) && /C\.sheet\(st\.secs, st\.cols, V\.cellText\)/.test(f); })());
t('5g 紙は施設名と印刷日の印を持ち、施設情報を待ってから刷る', /id="aa-sheet"[\s\S]*data-su-print-head="name date"/.test(HTML) && /SUPrint\.facGate\(/.test(MORE));
t('5h 保存していない変更がある時は刷らない', /if \(st\.dirty\) \{ V\.msg\('保存していない変更があります。/.test(MORE));
t('5i 紙は A4 縦・画面では出さない・印刷の間だけ紙だけを出す', /@page aasheet \{ size: A4 portrait;/.test(CSS) && /@media screen \{ #aa-sheet \{ display: none !important; \} \}/.test(CSS) && /html\.su-aa-print body > \*:not\(#aa-sheet\) \{ display: none !important; \}/.test(CSS));
t('5j 印刷の部品の版は、ほかの画面と同じ', ['su-facility.js', 'su-print.js', 'su-print.css'].every((f) => { const m = new RegExp(f.replace('.', '\\.') + '\\?v=([0-9.\\-]+)').exec(rd('app-access-more.js')); const o = new RegExp(f.replace('.', '\\.') + '\\?v=([0-9.\\-]+)').exec(rd('login-invite.js')); return m && o && m[1] === o[1]; }));

console.log('\n— 6 札 —');
const win = { SUTileBadge: { make: (o) => { win.made = o; return { start() {}, apply() {} }; } } };
vm.runInNewContext(rd('su-retdev-badge.js'), { window: win });
const B = win.SURetdevBadge;
t('6a 職員マスタのタイルに、管理者だけ・数だけの口で出す（.due を付けない・現場の端末に出さない）', win.made.href === 'staff-master.html' && win.made.roles.join() === 'admin' && win.made.rpc === 'app_access_retired_badge' && !win.made.due && !win.made.fieldOk);
t('6b 札の文', B.text({ ok: true, staff: 1, devices: 2 }) === '退職者の端末 2台（アプリの使える人で取り消す）');
const BAD = [null, {}, { ok: true, staff: 0, devices: 0 }, { ok: true, staff: 1, devices: 0 }, { ok: false, staff: 1, devices: 1 }, { ok: true, staff: '1', devices: 1 }, { ok: true, staff: 1, devices: 1.5 }, { ok: true, staff: 1, devices: -1 }];
t('6c 0台・形の違う答えは出さない', BAD.every((d) => B.text(d) === ''));
t('6d 画面の部品と同じ文', [{ ok: true, staff: 3, devices: 7 }].concat(BAD).every((d) => B.text(d) === C.badgeText(d)));
t('6e 共通の作りが無ければ何もしない', (() => { const w = {}; vm.runInNewContext(rd('su-retdev-badge.js'), { window: w }); return !w.SURetdevBadge; })());
const IDX = rd('index.html');
const ver = (s, f) => (s.match(new RegExp(f.replace(/\./g, '\\.') + '\\?v=[0-9.\\-]+', 'g')) || []);
t('6f メニューは先読みと同じ版で読み、開始と付け直しを呼び、見た目を持つ', ver(IDX, 'su-retdev-badge.js').length === 2 && new Set(ver(IDX, 'su-retdev-badge.js')).size === 1 && /SURetdevBadge\.start\(main\)/.test(IDX) && /SURetdevBadge\.apply\(main\)/.test(IDX) && (IDX.match(/\.tile \.retdevdue/g) || []).length === 3);

console.log('\n— 7 画面の部品 —');
[['app-access-more.js', MORE], ['app-access-calc.js', code('app-access-calc.js')], ['su-retdev-badge.js', code('su-retdev-badge.js')]].forEach(([f, s]) => {
  t('7a ' + f + ': innerHTML・console・端末の控え・外への送信を使わない', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|console\.|localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|sendBeacon/.test(s));
});
t('7b 取り消しは2回押し: 1回目は印を付けるだけで口を呼ばず、同じ人の2回目だけ口を呼ぶ', (() => {
  const f = /function press\(r\) \{[\s\S]*?\n  \}/.exec(MORE)[0];
  const first = f.indexOf('if (armed !== r.staffId) {'), ret = f.indexOf('return;', first), call = f.indexOf("rpc('app_access_retired_revoke'");
  return first > 0 && ret > first && call > ret && (MORE.match(/app_access_retired_revoke/g) || []).length === 1;
})());
t('7c 1回目の印は5秒で消える・読み直すと消える', /var ARM_MS = 5000;/.test(MORE) && /armTm = setTimeout\(function \(\) \{ disarm\(\); drawRet\(\); \}, ARM_MS\);/.test(MORE) && /\$\('rt-reload'\)\.addEventListener\('click', function \(\) \{ if \(retBusy\) return; disarm\(\); loadRet\(\); \}\);/.test(MORE));
t('7c2 速すぎる2打目（ダブルクリック）では取り消さず、取り消しの答えは必ず止めを外す', /var ARM_MIN = 700;/.test(MORE) && /if \(Date\.now\(\) - armAt < ARM_MIN\) return;/.test(MORE) && MORE.indexOf('if (Date.now() - armAt < ARM_MIN) return;') < MORE.indexOf("rpc('app_access_retired_revoke'") && /then\(function \(x\) \{\s*busy\(false\);/.test(MORE));
t('7c3 施設情報を待つ間に表を変えた時は刷らない・画面全体を刷っても足した節は紙に出さない', /function go\(\) \{\s*var now = V\.state\(\);\s*if \(!now\.ready \|\| now\.dirty \|\| now\.busy\)/.test(MORE) && /#v-devices, #v-more, \.aa-print-row \{ display: none !important; \}/.test(CSS));
t('7d 足した節は、管理者と確かめて表を読めた後にだけ出す', /if \(started \|\| !st\.admin\) return;/.test(MORE) && /<div id="v-more" hidden>/.test(HTML) && /id="b-print" hidden/.test(HTML) && /aa:ready/.test(code('app-access.js')));
t('7e 口がまだ無い時は「まだ使えません」と出す（表は動く）', (MORE.match(/まだ使えません（データベースの準備待ちです）/g) || []).length === 2);
t('7f 読む口は記録・一覧・取り消しの3つだけ（決まりを書き換えない）', (() => { const n = (MORE.match(/rpc\('([a-z_]+)'/g) || []).map((x) => x.slice(5, -1)).sort(); return n.join() === 'app_access_log,app_access_retired_list,app_access_retired_revoke'; })());
t('7g 画面は計算 → 表 → 足した節の順に読み、先読みと同じ版', (() => {
  const a = HTML.indexOf('<script src="app-access-calc.js'), b = HTML.indexOf('<script src="app-access.js'), c = HTML.indexOf('<script src="app-access-more.js');
  return a > 0 && a < b && b < c && ['app-access-calc.js', 'app-access.js', 'app-access-more.js'].every((f) => ver(HTML, f).length === 2 && new Set(ver(HTML, f)).size === 1);
})());
const GI = rd('.gitignore');
t('7h 公開の許可に全部ある', ['app-access-calc.js', 'app-access-more.js', 'su-retdev-badge.js', 'check/unit/app_access_more_test.js'].every((f) => GI.split('\n').includes('!/' + f)));
t('7i 使い方の頁に足した節の説明がある', /変更の記録/.test(rd('help.html')) && /メニューの試し見/.test(rd('help.html')) && /退職した方に残っている端末/.test(rd('help.html')));

console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' passed / ' + fail + ' failed');
process.exit(fail ? 1 : 0);
