/* メニューの「勤怠管理」のタイルの、打刻のタブレットを置いた後の最初の3日の札（su-kclock-badge.js）の試験（2026-12-30 新設・本人指示）
   実行: node check/unit/su_kclock_badge_test.js
   守りたいこと: 管理者だけ・数だけの口・.due でない／札の文は「打刻 押した人数／予定の人数 人」だけ（名前・番号を出さない）／
                3日を過ぎた・形が違う・読めない時は出さない／メニューは先読みと同じ版で読み、付け直しと開始を呼ぶ／公開の許可にある */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const BADGE = read('su-kclock-badge.js'), IDX = read('index.html');
let opt = null;
const win = { SUTileBadge: { make: (o) => { opt = opt || o; return { start() {}, apply() {} }; } } };
vm.runInNewContext(BADGE, { window: win });
const T = win.SUKclockBadge.text;

console.log('\n— 1. 役割と口 —');
t('札は管理者だけ・数だけの口・勤怠管理のタイル・.due でない名前', !!opt && opt.href === 'kintai.html' && opt.cls === 'kclockdue' && JSON.stringify(opt.roles) === '["admin"]' && opt.rpc === 'kintai_clock_start_badge' && !opt.due && !opt.fieldOk && !opt.read && typeof opt.args === 'function');
t('共通の作りが無ければ何もしない', (() => { const w = {}; vm.runInNewContext(BADGE, { window: w }); return !w.SUKclockBadge; })());
t('部品は端末に何も残さない・通信を自分で持たない', !/localStorage|sessionStorage|fetch\(|XMLHttpRequest|innerHTML/.test(BADGE.replace(/\/\*[\s\S]*?\*\//g, '')));

console.log('\n— 2. 札の文 —');
t('1〜3日目: 「打刻 押した人数／予定の人数 人」', T({ ok: true, show: true, day: 1, punched: 5, planned: 12 }) === '打刻 5／12人' && T({ ok: true, show: true, day: 3, punched: 0, planned: 8 }) === '打刻 0／8人');
t('予定が0人で押した人がいる日は人数だけ・どちらも0なら出さない', T({ ok: true, show: true, day: 2, punched: 4, planned: 0 }) === '打刻 4人' && T({ ok: true, show: true, day: 2, punched: 0, planned: 0 }) === '');
const bad = [null, undefined, {}, 'x', { ok: false, show: true, day: 1, punched: 1, planned: 2 }, { ok: true, show: false }, { ok: true, show: false, day: 1, punched: 1, planned: 2 },
  { ok: true, show: true, day: 4, punched: 1, planned: 2 }, { ok: true, show: true, day: 0, punched: 1, planned: 2 }, { ok: true, show: true, day: '1', punched: 1, planned: 2 },
  { ok: true, show: true, day: 1, punched: -1, planned: 2 }, { ok: true, show: true, day: 1, punched: 1.5, planned: 2 }, { ok: true, show: true, day: 1, punched: '3', planned: 2 },
  { ok: true, show: true, day: 1, punched: 1, planned: 100001 }, { ok: true, show: true, day: 1, punched: 1 }, { ok: true, show: 'true', day: 1, punched: 1, planned: 2 }];
t('3日を過ぎた・出さない印・形が違う・数でない時は出さない', bad.every((d) => T(d) === ''), bad.map((d) => T(d)));
t('答えにほかの物（名前など）が混ざっても、札に出るのは数だけ', T({ ok: true, show: true, day: 1, punched: 2, planned: 3, name: '架空 一郎', staff: ['x'] }) === '打刻 2／3人');

console.log('\n— 2b. 置いた日は施設情報の日付で決める（2026-12-30 本人指示） —');
{
  const K = require(path.join(ROOT, 'su-kclock-badge.js'));
  const at = (ymd, h) => Date.parse(ymd + 'T' + (h || '12:00') + ':00+09:00');
  const sec = { placedOn: '2026-12-30' };
  const fakeDate = (ms) => { const D = function (v) { return new Date(v); }; D.UTC = Date.UTC; D.now = () => ms; return D; };
  t('日付の読み方: 暦にある日付だけ・ほかは空', K.placedOf(sec) === '2026-12-30' && K.placedOf({ placedOn: '2026-02-30' }) === '' && K.placedOf({ placedOn: '2026/12/30' }) === ''
    && K.placedOf({ placedOn: 20261230 }) === '' && K.placedOf(null) === '' && K.placedOf([]) === '' && K.placedOf('2026-12-30') === '' && K.placedOf({ placedOn: '1999-01-01' }) === '');
  t('置いた日〜3日目は日付を渡して聞く（日本時間の日付で数える・年をまたいでも）', JSON.stringify(K.argsOf(sec, at('2026-12-30', '00:00'))) === '{"p_placed":"2026-12-30"}'
    && JSON.stringify(K.argsOf(sec, at('2026-12-31'))) === '{"p_placed":"2026-12-30"}' && JSON.stringify(K.argsOf(sec, at('2027-01-01', '23:59'))) === '{"p_placed":"2026-12-30"}');
  t('置く前の日・4日目からは聞かない', K.argsOf(sec, at('2026-12-29', '23:59')) === false && K.argsOf(sec, at('2027-01-02', '00:00')) === false && K.argsOf(sec, at('2027-06-01')) === false);
  t('書いていない・崩れている時は値なしで聞く（今までどおり端末の最初の打刻の日）', K.argsOf(null, at('2026-12-30')) === null && K.argsOf({}, at('2026-12-30')) === null && K.argsOf({ placedOn: 'x' }, at('2026-12-30')) === null);
  t('公開の前の確かめ: 正しい・無いは何も言わず、崩れた欄・知らない欄・塊でない物は場所を答える', K.checkSection(sec).length === 0 && K.checkSection(null).length === 0 && K.checkSection(undefined).length === 0
    && K.checkSection({ placedOn: '2026-13-01' }).join() === 'placedOn' && K.checkSection({ placedOn: '2026-12-30', spaceship: 1 }).join() === 'spaceship' && K.checkSection('x').join() === 'kintaiClock' && K.checkSection([1]).join() === 'kintaiClock');
  /* メニューの中: 施設情報の節を読んで口へ渡す値を決める */
  let o2 = null; const secNow = { v: null };
  const w2 = { SUTileBadge: { make: (o) => { if (o.cls === 'kclockdue') o2 = o; return { start() {}, apply() {} }; } }, SUFacility: { section: (n) => (n === 'kintaiClock' ? secNow.v : { placedOn: '2000-01-01' }) } };
  vm.runInNewContext(BADGE, { window: w2, Date: fakeDate(at('2026-12-31')) });
  secNow.v = sec; const a1 = o2.args(); secNow.v = null; const a2 = o2.args(); secNow.v = { placedOn: '2026-12-01' }; const a3 = o2.args();
  t('メニューは施設情報の kintaiClock だけを読み、日付があれば渡し・無ければ値なし・3日の外は聞かない', JSON.stringify(a1) === '{"p_placed":"2026-12-30"}' && a2 === null && a3 === false);
  const w3 = { SUTileBadge: { make: (o) => { if (o.cls === 'kclockdue') o2 = o; return { start() {}, apply() {} }; } }, SUFacility: { section: () => { throw new Error('x'); } } };
  vm.runInNewContext(BADGE, { window: w3, Date: fakeDate(at('2026-12-31')) });
  t('施設情報を読めない・部品が無い時は値なしで聞く（札を止めない）', o2.args() === null && (() => { const w = { SUTileBadge: { make: (o) => { if (o.cls === 'kclockdue') o2 = o; return { start() {}, apply() {} }; } } }; vm.runInNewContext(BADGE, { window: w, Date: fakeDate(0) }); return o2.args() === null; })());
  /* 聞き始めるのは、施設情報を読み終えた後か3秒後 */
  const boot = (fac, state) => {
    const log = [], timers = [], onload = []; let ready = null;
    const w = { SUTileBadge: { make: (o) => ({ start: (r) => { if (o.cls === 'kclockdue') log.push(r); }, apply() {} }) }, addEventListener: (n, fn) => { if (n === 'load') onload.push(fn); } };
    if (fac) w.SUFacility = { section: () => null, onReady: (fn) => { ready = fn; } };
    vm.runInNewContext(BADGE, { window: w, document: { readyState: state || 'complete' }, setTimeout: (fn, ms) => timers.push([fn, ms]), Date });
    return { w, log, timers, onload, fire: () => ready && ready() };
  };
  const b1 = boot(true); b1.w.SUKclockBadge.start('R'); const before = b1.log.length; b1.fire(); b1.fire(); b1.timers.forEach((x) => x[0]());
  t('施設情報を読み終えるまで聞き始めない・読み終えたら1回だけ始める', before === 0 && b1.log.join() === 'R' && b1.timers.length === 1 && b1.timers[0][1] === 3000);
  const b2 = boot(true); b2.w.SUKclockBadge.start('R'); b2.timers[0][0](); b2.fire();
  t('3秒待っても読み終えない時は始める（後から読み終えても2回目は始めない）', b2.log.join() === 'R');
  const b3 = boot(false); b3.w.SUKclockBadge.start('R');
  t('施設情報の部品が無い時はすぐ始める', b3.log.join() === 'R' && b3.timers.length === 0);
  const b4 = boot(true, 'loading'); b4.w.SUKclockBadge.start('R'); const b4a = b4.log.length; b4.onload.forEach((fn) => fn()); const b4b = b4.log.length; b4.fire();
  t('画面を読み終える前に呼ばれた時は、読み終えてから施設情報を待つ', b4a === 0 && b4b === 0 && b4.log.join() === 'R');
  /* 共通の作り: args の答えで口の呼び方を変える */
  const TB = read('su-tile-badge.js');
  const runTile = (args) => new Promise((done) => {
    const calls = []; const el = { querySelectorAll: () => [] };
    const w = { SUMenu: { hasLogin: () => true, loadAuth: () => Promise.resolve() }, addEventListener() {},
      SUAuth: { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: 'admin' }), client: () => ({ rpc: function () { calls.push([].slice.call(arguments)); return Promise.resolve({ data: { n: 1 } }); } }) } };
    const ctx = { window: w, document: { readyState: 'complete', addEventListener() {}, createElement: () => ({}) }, localStorage: { getItem: () => null }, setTimeout, Promise, Date };
    vm.runInNewContext(TB, ctx);
    const opt = { href: 'x.html', cls: 'c', roles: ['admin'], rpc: 'p', text: () => '', after: () => done(calls) };
    if (args !== undefined) opt.args = args;
    w.SUTileBadge.make(opt).start(el);
  });
  Promise.all([runTile(undefined), runTile(() => null), runTile(() => ({ p_placed: '2026-12-30' })), runTile(() => false), runTile(() => { throw new Error('x'); })]).then((r) => {
    t('共通の作り: args が無い・null・例外なら今までどおり名前だけで聞く', JSON.stringify(r[0]) === '[["p"]]' && JSON.stringify(r[1]) === '[["p"]]' && JSON.stringify(r[4]) === '[["p"]]', r);
    t('共通の作り: 値があれば添えて聞き、false なら聞かない', JSON.stringify(r[2]) === '[["p",{"p_placed":"2026-12-30"}]]' && r[3].length === 0, r);
    finish();
  }).catch((e) => { t('共通の作りの試験が動く', false, String(e)); finish(); });
}
t('施設情報の部品は節 kintaiClock を読める・メニューは札の部品より前に施設情報を読むとは限らないので、札は聞く時に読む', /kintaiClock: function \(p\) \{ return p\.kintaiClock; \}/.test(read('su-facility.js')) && /args: function \(\) \{/.test(BADGE));
t('公開の前の確かめは部品の checkSection を使う・見本に書き方がある', /su-kclock-badge\.js'\)\)\.checkSection\(p\.kintaiClock\)/.test(read('check/facility-secret-check.mjs')) && /"_noteKintaiClock"/.test(read('facility-profile.sample.json')));

console.log('\n— 2c. 月に1回の札（本人指示 2026-12-31） —');
{
  const made = [], ev = [];
  const w = { SUTileBadge: { make: (o) => { made.push(o); return { start: () => ev.push('s:' + o.cls), apply: () => ev.push('a:' + o.cls) }; } } };
  vm.runInNewContext(BADGE, { window: w, document: { readyState: 'complete' }, Date });
  const m = made[1], M = w.SUKclockBadge.monthText;
  t('別の札: 管理者だけ・数だけの別の口・勤怠管理のタイル・.due でない・現場の端末に出さない', made.length === 5 && m.href === 'kintai.html' && m.cls === 'kclockmon' && JSON.stringify(m.roles) === '["admin"]' && m.rpc === 'kintai_clock_month_badge' && !m.due && !m.fieldOk && !m.args);
  t('札の文は月分の名前と人数だけ', M({ ok: true, show: true, ym: '2027-01', count: 2, name: '架空 一郎' }) === '1月分 1回も押していない人 2人' && M({ ok: true, show: true, ym: '2026-12', count: 11 }) === '12月分 1回も押していない人 11人');
  t('0人・出さない印・形が違う時は出さない', [null, {}, { ok: true, show: false }, { ok: true, show: true, ym: '2027-01', count: 0 }, { ok: true, show: true, ym: '2027-13', count: 1 }, { ok: true, show: true, ym: '<b>', count: 1 },
    { ok: true, show: true, ym: '2027-01', count: '2' }, { ok: true, show: true, ym: '2027-01', count: -1 }, { ok: false, show: true, ym: '2027-01', count: 1 }].every((d) => M(d) === ''));
  w.SUKclockBadge.start('R'); w.SUKclockBadge.apply('R');
  t('始める・付け直す時は5つとも（3日の札が終わった後もほかの札は聞く）', ev.join() === 's:kclockmon,s:kclockpv,s:kclockny,s:kclockext,s:kclockdue,a:kclockdue,a:kclockmon,a:kclockpv,a:kclockny,a:kclockext', ev);

  console.log('\n— 2d. 締めの前の下見の札と年末年始手当の確かめの札（本人指示 2027-01-01） —');
  const pv = made[2], ny = made[3], P = w.SUKclockBadge.previewText, N = w.SUKclockBadge.newYearText;
  t('下見の札: 管理者だけ・数だけの別の口・勤怠管理のタイル・.due でない・現場の端末に出さない', pv.href === 'kintai.html' && pv.cls === 'kclockpv' && JSON.stringify(pv.roles) === '["admin"]' && pv.rpc === 'kintai_preview_badge' && !pv.due && !pv.fieldOk && !pv.args);
  t('年末年始の札: 管理者だけ・数だけの別の口・勤怠管理のタイル・.due でない・現場の端末に出さない', ny.href === 'kintai.html' && ny.cls === 'kclockny' && JSON.stringify(ny.roles) === '["admin"]' && ny.rpc === 'kintai_newyear_badge' && !ny.due && !ny.fieldOk && !ny.args);
  t('下見の札の文は残りの数だけ・今日まだ数えていない日は「下見 未確認」', P({ ok: true, show: true, ym: '2027-01', n: 7, fresh: true, name: '架空 一郎' }) === '下見 残り7件' && P({ ok: true, show: true, ym: '2027-01', n: null, fresh: false }) === '下見 未確認');
  t('下見の札: 0件・出さない日・形が違う時は出さない', [null, {}, { ok: true, show: false }, { ok: true, show: true, n: 0, fresh: true }, { ok: true, show: true, n: '3', fresh: true }, { ok: true, show: true, n: -1, fresh: true },
    { ok: true, show: true, n: 3 }, { ok: true, show: true, n: 3, fresh: 'yes' }, { ok: false, show: true, n: 3, fresh: true }].every((d) => P(d) === ''));
  t('年末年始の札の文は人数だけ（本人指示の文のまま）', N({ ok: true, show: true, count: 3, names: ['架空 一郎'] }) === '年末年始手当の確かめ 3名');
  t('年末年始の札: 0名・出さない日・形が違う時は出さない', [null, {}, { ok: true, show: false }, { ok: true, show: true, count: 0 }, { ok: true, show: true, count: '2' }, { ok: true, show: true, count: 1.5 }, { ok: false, show: true, count: 2 }].every((d) => N(d) === ''));

  console.log('\n— 2e. 3日たっても確認していない、外の支援の予定の変更の札（本人指示 2027-01-02） —');
  const xb = made[4], X = w.SUKclockBadge.extText;
  t('管理者だけ・数だけの別の口・勤怠管理のタイル・.due でない・現場の端末に出さない', xb.href === 'kintai.html' && xb.cls === 'kclockext' && JSON.stringify(xb.roles) === '["admin"]' && xb.rpc === 'kintai_ext_stale_badge' && !xb.due && !xb.fieldOk && !xb.args);
  t('文は件数だけ', X({ ok: true, show: true, count: 2, name: '架空 一郎' }) === '支援の変更 3日未確認 2件');
  t('0件・出さない印・形が違う時は出さない', [null, {}, { ok: true, show: false, count: 2 }, { ok: true, show: true, count: 0 }, { ok: true, show: true, count: '2' }, { ok: true, show: true, count: 1.5 }, { ok: false, show: true, count: 2 }].every((d) => X(d) === ''));
}

console.log('\n— 3. メニューと公開 —');
const ver = (s, f) => (s.match(new RegExp(f.replace('.', '\\.') + '\\?v=([0-9.-]+)', 'g')) || []);
t('メニューは札の部品を、先読みと同じ版で読み、付け直しと開始を呼ぶ', ver(IDX, 'su-kclock-badge.js').length === 2 && new Set(ver(IDX, 'su-kclock-badge.js')).size === 1 && /SUKclockBadge\.apply\(main\)/.test(IDX) && /SUKclockBadge\.start\(main\)/.test(IDX));
t('共通の作り（su-tile-badge.js）より後に読む', IDX.indexOf('<script src="su-tile-badge.js') >= 0 && IDX.indexOf('<script src="su-tile-badge.js') < IDX.indexOf('<script src="su-kclock-badge.js'));
t('メニューの札の見た目は5つの札で同じ（3か所）', (IDX.match(/\.tile \.kclockdue, \.tile \.kclockmon, \.tile \.kclockpv, \.tile \.kclockny, \.tile \.kclockext \{/g) || []).length === 3);
t('公開の許可に部品がある', read('.gitignore').split('\n').indexOf('!/su-kclock-badge.js') >= 0);

function finish() {
  console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
}
