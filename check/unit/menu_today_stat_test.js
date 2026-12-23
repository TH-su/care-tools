/* menu_today_stat_test.js — 今日やることの札の出た回数・押された回数と「ほか」へのまとめ（2026-12-12 本人指示）
   実行: node check/unit/menu_today_stat_test.js
   守ること:
     1. 数えるのは端末の中だけ・役割（管理者・事務所・現場）ごと・札の控えの名前と日ごとの2つの数だけ（氏名・札の文・時刻は持たない）
     2. 30日より前の日は捨てる・壊れた控えは空として扱う・役割が分からない時は数えない
     3. 押された割合は30日分。10回以上出て10%未満の札だけ「ほか」の対象
     4. 管理者が役割ごとに選んだ時だけまとめる（hide[役割] の予約の鍵 '#todaylow'・既定はまとめない）・赤の札はまとめない
     5. 帯は数えるだけで送らない（通信なし）・帯に出た回数はページを開いている間1回だけ・管理者の画面は氏名を出さない
   ★画面は架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'su-menu.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const MS = fs.readFileSync(path.join(ROOT, 'menu-settings.js'), 'utf8');
const MSH = fs.readFileSync(path.join(ROOT, 'menu-settings.html'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); } }

function load() {
  const store = {};
  const box = {
    window: {}, document: { readyState: 'loading', addEventListener() {} },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    console
  };
  box.window = box; box.addEventListener = () => {};
  vm.createContext(box); vm.runInContext(SRC, box);
  return { M: box.SUMenu, store };
}
const { M, store } = load();

/* 1 数える */
t('役割が分からない時は数えない', M.bumpToday('pending', 'eql_menu_due', 'shown', '2026-12-12') === false && !store.su_menu_today);
t('形の違う控えの名前は数えない', M.bumpToday('admin', 'Eql<x>', 'shown', '2026-12-12') === false);
t('種類の違う数え方は数えない', M.bumpToday('admin', 'eql_menu_due', 'open', '2026-12-12') === false);
for (let i = 0; i < 20; i++) M.bumpToday('admin', 'eql_menu_due', 'shown', '2026-12-12');
M.bumpToday('admin', 'eql_menu_due', 'click', '2026-12-12');
for (let i = 0; i < 10; i++) M.bumpToday('admin', 'tp_menu_due', 'shown', '2026-12-12');
for (let i = 0; i < 5; i++) M.bumpToday('admin', 'tp_menu_due', 'click', '2026-12-12');
for (let i = 0; i < 3; i++) M.bumpToday('office', 'cm_menu_due', 'shown', '2026-12-11');
const raw = JSON.parse(store.su_menu_today);
t('残す形は {v:1,r:{役割:{名前:{日:[出た,押された]}}}} だけ', JSON.stringify(raw) === JSON.stringify({ v: 1, r: { admin: { eql_menu_due: { '2026-12-12': [20, 1] }, tp_menu_due: { '2026-12-12': [10, 5] } }, office: { cm_menu_due: { '2026-12-11': [3, 0] } }, field: {} } }), raw);
t('鍵は su_menu_today の1つだけ', Object.keys(store).join() === 'su_menu_today', Object.keys(store));

/* 2 30日・壊れた控え */
store.su_menu_today = JSON.stringify({ v: 1, r: { admin: { eql_menu_due: { '2026-11-12': [9, 0], '2026-11-13': [4, 1], '2026-12-12': [20, 1] }, bad: 1 }, office: 'x' } });
let f = M.readToday('2026-12-12');
t('30日より前（11/12）は捨て、11/13 から残す', JSON.stringify(f.r.admin.eql_menu_due) === JSON.stringify({ '2026-11-13': [4, 1], '2026-12-12': [20, 1] }), f.r.admin);
t('壊れた所は空', JSON.stringify(f.r.office) === '{}' && JSON.stringify(f.r.field) === '{}');
store.su_menu_today = '{壊れ';
t('読めない控えは空', JSON.stringify(M.readToday('2026-12-12').r.admin) === '{}');
t('押された数が出た数を超える日は捨てる', JSON.stringify(M.cleanToday({ v: 1, r: { admin: { a_due: { '2026-12-12': [1, 2] } } } }, '2026-12-12').r.admin) === '{}');

/* 3 割合 */
const R = M.todayRates({ a_due: { '2026-12-01': [6, 0], '2026-12-12': [6, 0] }, b_due: { '2026-12-12': [10, 1] }, c_due: { '2026-12-12': [9, 0] }, d_due: { '2026-12-12': [20, 2] }, e_due: { '2026-11-01': [50, 0] } }, '2026-12-12');
t('30日分を合計（12回出て0回）＝まとめる対象', R.a_due.shown === 12 && R.a_due.click === 0 && R.a_due.low === true, R.a_due);
t('ちょうど10%はまとめない', R.b_due.low === false && Math.abs(R.b_due.rate - 0.1) < 1e-9, R.b_due);
t('10回未満は決めない', R.c_due.low === false, R.c_due);
t('20回で2回は10%でまとめない', R.d_due.low === false);
t('30日より前だけの札は出ない', !('e_due' in R));
t('しきい値は 10回・10%・30日', M.TODAY_MIN === 10 && M.TODAY_RATE === 0.1 && M.TODAY_DAYS === 30);

/* 4 管理者の選び */
t('設定が無い時はまとめない', M.todayLowOn(null, 'admin') === false);
t("hide[役割] に '#todaylow' がある役割だけまとめる", M.todayLowOn({ ver: 1, hide: { office: ['#todaylow'] } }, 'office') === true && M.todayLowOn({ ver: 1, hide: { office: ['#todaylow'] } }, 'admin') === false);
t('役割が分からない時はまとめない', M.todayLowOn({ ver: 1, hide: { admin: ['#todaylow'] } }, 'pending') === false);
t('予約の鍵はどのボタンにも当たらない形（リンク先として通らない）', M.tileHrefOk('#todaylow') === false);

const b = INDEX.indexOf('/* TODAY_BEGIN'), e = INDEX.indexOf('/* TODAY_END */');
const box = {}; vm.createContext(box);
vm.runInContext(INDEX.slice(b, e) + '\nthis.todaySplit = todaySplit;', box);
const it = (k, txt, legal) => ({ k, nm: k, txt, legal: legal || '', go: 'x.html' });
const rates = { a_due: { low: true }, b_due: { low: false }, c_due: { low: true } };
let sp = box.todaySplit([it('a_due', '期限切れ1'), it('b_due', '要注意1'), it('c_due', '期限切れ1', '法定の期限切れ1')], rates, true);
t('押されることの少ない札だけ「ほか」・赤の札はまとめない', sp.low.map((x) => x.k).join() === 'a_due' && sp.main.map((x) => x.k).join() === 'b_due,c_due', sp);
sp = box.todaySplit([it('a_due', '期限切れ1')], rates, false);
t('選んでいない役割はまとめない', sp.low.length === 0 && sp.main.length === 1);

/* 5 帯・管理者の画面 */
const dt = INDEX.slice(INDEX.indexOf('function drawToday()'), INDEX.indexOf('var cache = null, role = null'));
t('帯は通信しない・保存領域を直接読まない', !/fetch\(|rpc\(|XMLHttpRequest|localStorage|sendBeacon/.test(dt));
t('帯に出た回数はページを開いている間1回だけ', /tdShown\[tdRole \+ '\|' \+ it\.k\]/.test(dt));
t('帯から押された回数を数える（札の控えの名前だけ）', /bumpToday\(role, a\.getAttribute\('data-td'\), 'click'\)/.test(dt));
t('「ほか」の行は札の名前（タイルの名前）だけを textContent で出す', /'ほか（押されることの少ない札）：' \+ sp\.low\.map\(function \(x\) \{ return x\.nm; \}\)/.test(dt) && !/innerHTML/.test(dt));
t('数える部品は送らない', !/su_menu_today[\s\S]{0,40}(fetch|rpc)/.test(SRC));
const tds = MS.slice(MS.indexOf('function drawTdStats()'), MS.indexOf('// 見本（完成した毬'));
t('管理者の画面は札の名前と数だけ（氏名・札の文を読まない）・書かない', /SUMenu\.readToday\(today\)/.test(tds) && !/bumpToday|setItem|innerHTML/.test(tds));
t('管理者の画面は30日分を役割ごとに並べる', /todayRates\(f\.r\[r\[0\]\], today\)/.test(tds) && /'押された割合'/.test(tds));
t('保存の時に予約の鍵を持ち回る', /if \(model\.hide\[r\[0\]\]\[SUMenu\.TODAY_LOW\]\) list\.push\(SUMenu\.TODAY_LOW\);/.test(MS));
t('管理者の画面に役割ごとの選ぶ欄がある', ['admin', 'office', 'field'].every((r) => MSH.includes('name="tdlow" value="' + r + '"')));

/* 6 表の「写す」（2026-12-23 本人指示） */
const cps = MS.slice(MS.indexOf('var tdText'), MS.indexOf('function drawTdStats()'));
t('「写す」はクリップボードだけ（送らない・端末に残さない）', /clipboard\.writeText\(text\)/.test(cps) && !/fetch|rpc\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|setItem|innerHTML/.test(cps));
t('「写す」は初めは隠れていて、表に数がある時だけ出す', /id="tdlow-copy"[^>]* hidden>写す<\/button>/.test(MSH) && /if \(any && cp\) \{[\s\S]{0,160}cp\.hidden = false;/.test(tds));
t('ボタンの無い前の版の画面でも止まらない', /if \(\$\('tdlow-copy'\)\) \$\('tdlow-copy'\)\.addEventListener/.test(cps));

console.log(`\nmenu_today_stat_test: ${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
