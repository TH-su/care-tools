/* メニューの上の「今日の数字」（su-six.js・su-six-calc.js・2026-12-25）の試験
   実行: node check/unit/su_six_test.js
   守ること: 現場の端末・現場のアカウント・ログインしていない時は何も読まず出さない。数だけを出す（氏名を画面にも端末にも出さない）。
     控えの形が違う・古い時は「—」。メニューに無い画面の数字は出さない。遅れた答えは捨てる。
   ★データはすべて架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const C = require(path.join(ROOT, 'su-six-calc.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info) : '')); } }
const tick = () => new Promise((r) => { let i = 12; const go = () => (--i <= 0 ? r() : setImmediate(go)); go(); });
const D = '2026-12-25', J = JSON.stringify;

/* 1. 控え */
t('要注意: 今日の控えだけ', C.alerts(J({ v: 1, at: D, hm: '10:20', n: 3, d: 1 }), D).n === 3 && C.alerts(J({ v: 1, at: '2026-12-24', hm: '10:20', n: 3 }), D) === null);
t('在庫: 30日前まで・先の日付は出さない', C.stock(J({ v: 1, at: '2026-11-25', n: 5 }), D).n === 5 && C.stock(J({ v: 1, at: '2026-11-24', n: 5 }), D) === null && C.stock(J({ v: 1, at: '2026-12-26', n: 5 }), D) === null);
t('体重: 今月の控えだけ', C.weight(J({ v: 1, at: '2026-12-03', ym: '2026-12', n: 7 }), D).n === 7 && C.weight(J({ v: 1, at: '2026-11-30', ym: '2026-11', n: 7 }), D) === null);
t('形が違う控えは出さない', [null, '', '{', '[]', J({ v: 2, at: D, hm: '1:00', n: 1 }), J({ v: 1, at: D, hm: '1:00', n: -1 }), J({ v: 1, at: D, hm: '1:00', n: '3' }), J({ v: 1, at: D, hm: '<b>', n: 1 })].every((x) => C.alerts(x, D) === null));
/* 2. デイ */
t('デイ: 同じ方は1回・入院中を除く', C.daycare([{ sched_id: 'a', resident_id: 1 }, { sched_id: 'b', resident_id: 1 }, { sched_id: 'c', resident_id: null }, { sched_id: 'd', resident_id: 4, hospitalized: true }]).n === 2);
t('デイ: 0行は読めない・番号の無い1行は予定なし', C.daycare([]) === null && C.daycare(null) === null && C.daycare([{ sched_id: null }]).n === 0);
/* 3. 出勤 */
const on = ['早', '日2', '遅', '(21', '（２２', '7-16', '9:30〜18', '8)(22', '早 /同', '9-12 13-17', '7)日'].map((x) => [x, C.onDuty(x, C.DEF)]);
t('勤務・夜勤入りは出勤', on.filter((x) => x[0] !== '7)日').every((x) => x[1]), on);
t('休み・夜勤明け・空欄・読めない字は数えない', ['休', '公休', '有給', '明', '7)', ')', '', null, '？', '18-9'].every((x) => !C.onDuty(x, C.DEF)));
const st = (id, o) => Object.assign({ id, name: '架空 太郎' }, o);
const duty = { mode: 'live', staff: [st('a'), st('b'), st('c', { status: '退職' }), st('d', { mainDivision: '訪問' }), st('e', { retireMonth: '2026-11' })], symbols: [],
  months: { '2026-12': { plan: { cells: { a: { 25: '早' }, b: { 25: '早' }, c: { 25: '早' }, e: { 25: '早' } }, subCells: { d: { 施設: { 25: '9-12' } } } }, actual: { cells: { b: { 25: '休' } } } } } };
t('実績があれば実績・退職は除く・応援の欄も数える', C.duty(duty, D).n === 2, C.duty(duty, D));
t('勤務表に今日が無い・切り替え前は読めない', C.duty(duty, '2026-12-24') === null && C.duty({ mode: 'none' }, D) === null && C.duty(null, D) === null);
t('答えに氏名を含めない', !/架空/.test(J(C.duty(duty, D))));

/* 4. 画面 */
function harness(o) {
  const calls = [], sets = [], store = Object.assign({}, o.store);
  const mk = (tag) => { const e = { tag, kids: [], at: {}, className: '', hidden: false, _t: '', appendChild(c) { e.kids.push(c); return c; }, removeChild(c) { e.kids.splice(e.kids.indexOf(c), 1); }, setAttribute(k, v) { e.at[k] = v; }, getAttribute: (k) => (k in e.at ? e.at[k] : null), get firstChild() { return e.kids[0]; }, get children() { return e.kids; }, set textContent(v) { e._t = v; }, get textContent() { return e._t + e.kids.map((k) => k.textContent).join(''); } }; return e; };
  const ul = mk('ul'), band = mk('nav'); band.hidden = true; band.querySelector = () => ul;
  const tiles = (o.tiles || ['https://th-su.github.io/care-log/', 'hospital-visit.html', 'daycare-roster.html', 'shift-app.html', 'supplies.html', 'weight-record.html']).map((h) => { const a = mk('a'); a.at.href = h; return a; });
  const ctx = { setTimeout: () => 0, Promise, Date: class extends Date { static now() { return Date.parse(D + 'T01:00:00Z'); } }, addEventListener() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k) => sets.push(k) },
    document: { readyState: 'complete', createElement: mk, addEventListener() {} } };
  ctx.window = ctx;
  const q = { select() { return q; }, eq(k, v) { calls.push(k + '=' + v); return q; }, is() { return Promise.resolve(o.visit || { count: 2 }); } };
  ctx.SUMenu = { hasLogin: () => o.login !== false, loadAuth: () => Promise.resolve() };
  ctx.SUAuth = { STATUS: { OK: 'ok' }, check: () => { calls.push('check'); return Promise.resolve({ status: 'ok', role: o.real || o.role }); }, client: () => ({ from: (x) => { calls.push(x); return q; }, rpc: (n) => { calls.push(n); return n === 'daycare_plan' ? Promise.resolve({ data: [{ sched_id: 'a', resident_id: 1 }] }) : (o.dutyFail ? Promise.reject(new Error('x')) : Promise.resolve({ data: duty })); } }) };
  vm.createContext(ctx);
  vm.runInContext(read('su-six-calc.js') + '\n' + read('su-six.js'), ctx);
  ctx.SUSix.start(band, { querySelectorAll: () => tiles });
  ctx.SUSix.role(o.role);
  return { ctx, band, ul, calls, sets, txt: () => ul.kids.map((li) => li.textContent) };
}
(async () => {
  let h = harness({ role: 'office', store: { cl_alerts_due: J({ v: 1, at: D, hm: '10:20', n: 3, d: 1 }) } });
  t('読む前から枠を出す（位置が後から動かない）', !h.band.hidden && h.ul.kids.length === 6);
  await tick();
  t('事務所: 6つの数字', J(h.txt()) === J(['要注意の方3名危険 1・10:20', '今日の受診2件受診連絡の予定', 'デイの利用1名予定', '今日の出勤2名夜勤を含む', '在庫が少ない品—開くと数えます', '今月の体重がまだ—開くと数えます']), h.txt());
  t('受診は今日の件数だけを聞く', h.calls.includes('visit_date=' + D));
  t('氏名を出さない・端末に書かない', !/架空/.test(h.ul.textContent) && h.sets.length === 0);
  for (const [nm, o] of [['現場の端末', { role: 'admin', store: { su_device_role: 'field' } }], ['現場のアカウント', { role: 'field' }], ['役割がまだ分からない', { role: 'pending' }], ['ログインしていない', { role: null }]]) {
    h = harness(o); await tick();
    t(nm + 'では出さず、何も読まない', h.band.hidden && h.calls.length === 0, h.calls);
  }
  h = harness({ role: 'admin', real: 'field' }); await tick();
  t('控えの役割と本当の役割が違えば共通 DB に聞かない', J(h.calls) === J(['check']), h.calls);
  h = harness({ role: 'admin', tiles: ['supplies.html'] }); await tick();
  t('メニューに無い画面の数字は出さず読まない', h.ul.kids.length === 1 && !h.calls.includes('daycare_plan'), h.calls);
  h = harness({ role: 'admin', dutyFail: true, visit: { error: { code: '42501' } } }); await tick();
  t('断られた・失敗した数字だけ「—」', /—読めませんでした/.test(h.txt()[1]) && /1名/.test(h.txt()[2]) && /—読めませんでした/.test(h.txt()[3]), h.txt());
  h = harness({ role: 'admin' }); h.ctx.SUSix.role(null); await tick();
  t('ログアウトの後に届いた答えは捨てる', h.band.hidden && h.ul.kids.length === 0);
  const IX = read('index.html');
  t('メニューに置き場と読み込みがある・印刷しない', /id="sixBand"[^>]*hidden/.test(IX) && IX.indexOf('src="su-six-calc.js') < IX.indexOf('src="su-six.js') && /@media print \{ \.six/.test(IX));
  t('公開するファイルに入っている', /^!\/su-six\.js$/m.test(read('.gitignore')) && /^!\/su-six-calc\.js$/m.test(read('.gitignore')));
  t('控えは現場の端末では書かない', /function lowMenuWrite\(n\) \{\s*if \(isFieldDevice\(\)\) return;/.test(read('supplies.html')) && /function wrMissMenuWrite_\(residents, n\)\{\s*if\(wrIsField\(\)/.test(read('weight-record.html')));
  say(pass + ' 合格 / ' + fail + ' 不合格');
  process.exit(fail ? 1 : 0);
})();
