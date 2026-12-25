/* 接続設定の「接続を確かめる」の毎朝の自動と7日分の控え・メニューの管理者の札（2026-12-13 本人指示）。
   1. 結果の種類（csHealthKinds_）: 判定の決まった項目だけから つながらない・版が違う・読めない・書けない を出す
   2. 控え（csLogPut_・csLogDays_）: 日付・系統・結果の種類だけ・7日で落ちる・今日の分は上書き・壊れた控えは使わない
   3. 控えに合言葉・URL・版の番号・受け口の答えが入らない（判定の結果から通しで作っても）
   4. 控えに残す時の守り（csHealthRecord_）: 現場の端末・ログインしていない・現場のアカウントでは残さない
   5. メニューの札（index.html の dueText）: 管理者だけ・食い違いの系統の数・0 と7日より前と壊れた形は出さない・系統と種類の表が接続設定と同じ
   6. メニューの部品（su-cs-health-auto.js）: その日の分が無い事務所・管理者の時だけ隠したフレームを1回開く・知らせは同じ出所のフレームからだけ・時間切れで外す
   7. 接続設定の自動の道: 隠したフレームの時だけ・メニューと同じ判定で回すかを決める・ボタンと同じ csHealthRun_ を通る・ゲートを通らなければ回さない
   架空の値だけを使う。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'connection-settings.html'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const AUTO = fs.readFileSync(path.join(ROOT, 'su-cs-health-auto.js'), 'utf8');
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
function cutFrom(text, name) {
  const h = text.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つからない: ' + name);
  let i = text.indexOf('{', h), d = 0;
  for (; i < text.length; i++) { if (text[i] === '{') d++; else if (text[i] === '}') { d--; if (d === 0) return text.slice(h, i + 1); } }
}
const cut = (n) => cutFrom(src, n);
function grab(text, re) { const m = text.match(re); if (!m) throw new Error('見つからない: ' + re); return m[0]; }

const store = {};
const box = {
  console, JSON, Date, Object, Array,
  localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
  window: {}, deviceRole: 'office', rendered: 0
};
vm.createContext(box);
vm.runInContext([
  grab(src, /var SYNC_SERVER_ID='silverunix-sync';/),
  grab(src, /var WIZ_TOKEN_SERVER = \{[^}]*\};/),
  grab(src, /var WIZ_TOKEN_UNSUPPORTED = \{[^}]*\};/),
  grab(src, /var CS_VER_NEED = \{[^}]*\};/),
  grab(src, /var CS_VER_NONE = \{[^}]*\};/),
  grab(src, /var CS_CAN = \{[^}]*\};/),
  grab(src, /var CS_LOG_KEY = [^\n]*/),
  grab(src, /var CS_LOG_SYS = \{[^}]*\};/),
  grab(src, /var CS_LOG_KIND = \{[^}]*\};/),
  grab(src, /var CS_LOG_NG = \{[^}]*\};/),
  cut('syncTargetVerdict'), cut('syncForeign'), cut('tokenVerdict_'),
  cut('csVerAtLeast_'), cut('csVerOf_'), cut('csHealthJudge_'),
  cut('csHealthKinds_'), cut('csYmd_'), cut('csYmdAdd_'), cut('csLogParse_'), cut('csLogWkOk_'), cut('csWeekMon_'), cut('csWeekSum_'), cut('csFixedKinds_'), cut('csWeekCarry_'), cut('csLogDays_'), cut('csLogPut_'), cut('csHealthRecord_'),
  cut('lsGetStr'),
  'function getDeviceRole(){ return deviceRole; }',
  'function csLogRender_(){ rendered++; }'
].join('\n'), box);

const OFFICE = { ok: true, role: 'office' }, ADMIN = { ok: true, role: 'admin' }, FIELD = { ok: true, role: 'field' };
const J = (id, r, login) => box.csHealthJudge_(id, '架空の系統', r, login || OFFICE);
const ping = (json, status) => ({ reach: 'ok', status: status || 200, json });
const K = (id, r, login) => box.csHealthKinds_(J(id, r, login)).join(',');

console.log('\n— 1. 結果の種類 —');
t('つながらない → reach', K('ws', { reach: 'offline', msg: '架空' }) === 'reach');
t('接続先が入っていない → none（食い違いにしない）', K('weight', { reach: 'nourl' }) === 'none');
t('合言葉違い → 読めない・書けない', K('tp', ping({ ok: false, error: 'unauthorized' })) === 'read,write');
t('別のアプリ → 読めない・書けない', K('ws', { reach: 'foreign' }) === 'read,write');
t('合言葉が入っていない → 読めない・書けない', K('adm', { reach: 'notoken' }) === 'read,write');
t('見るだけの合言葉 → 書けない', K('geno', ping({ ok: true, auth: 'ok', role: 'view', codeVersion: '2026-11-03.1' })) === 'write');
t('古い版 → 版が違う', K('analyzer', ping({ ok: true, server: 'shiftanalyzer-gas', role: 'rw', codeVersion: '2026-10-06.1' })) === 'ver');
t('読み取りにログインが要り現場のアカウント → 読めない', K('adm', ping({ ok: true, server: 'silverunix-admission', codeVersion: '2026-10-29.1', readRole: 'on' }), FIELD) === 'read');
t('食い違いなし → ok', K('master', ping({ ok: true, role: 'full', readRole: 'off' })) === 'ok');
t('確かめられない項目がある（統合同期の書く）→ unk', K('ws', ping({ ok: true, server: 'silverunix-sync', codeVersion: '2026-10-17.1' })) === 'unk');
t('ping の口の無い系統（つながるだけ）→ unk', K('haiben', { reach: 'unsupported' }) === 'unk');
t('形の違う答え → unk（✓ にしない）', K('tp', ping({ hello: 1 })) === 'unk');
t('判定が無い → unk', box.csHealthKinds_(null).join() === 'unk');
t('判定のどの「✕」も種類が1つ以上ある（✕ なのに種類なしを作らない）', [
  ['ws', { reach: 'offline' }], ['tp', ping({ ok: false, error: 'unauthorized' })], ['ws', { reach: 'foreign' }], ['adm', { reach: 'notoken' }],
  ['geno', ping({ ok: true, auth: 'ok', role: 'view', codeVersion: '2026-11-03.1' })], ['analyzer', ping({ ok: true, server: 'shiftanalyzer-gas', role: 'rw', codeVersion: '2026-10-06.1' })],
  ['adm', ping({ ok: true, server: 'silverunix-admission', codeVersion: '2026-10-29.1', readRole: 'on' }), { ok: false, role: '' }]
].every(([id, r, l]) => { const j = J(id, r, l); return j.mark !== 'ng' || box.csHealthKinds_(j).some((k) => box.CS_LOG_NG[k]); }));

console.log('\n— 2. 控え —');
const today = '2026-12-13';
const rows = [{ id: 'ws', kinds: ['reach'] }, { id: 'master', kinds: ['ok'] }];
const one = box.csLogPut_('', today, rows);
const o1 = JSON.parse(one);
t('形は {v:1, csh:true, at, days:[{d, r}]} だけ', JSON.stringify(Object.keys(o1)) === '["v","csh","at","days"]' && o1.at === today && JSON.stringify(Object.keys(o1.days[0])) === '["d","r"]', o1);
t('読み戻せる', JSON.stringify(box.csLogDays_(one, today)) === JSON.stringify([{ d: today, r: { ws: ['reach'], master: ['ok'] } }]));
// 9日分を順に足すと7日分だけ残る
let raw = '';
for (let i = 1; i <= 9; i++) raw = box.csLogPut_(raw, '2026-12-0' + i, rows);
let ds = box.csLogDays_(raw, '2026-12-09');
t('9日分を足すと新しい7日分だけ残る（新しい順）', ds.length === 7 && ds[0].d === '2026-12-09' && ds[6].d === '2026-12-03', ds.map((x) => x.d));
ds = box.csLogDays_(raw, '2026-12-13');
t('読む時も今日から7日より前は使わない（12/13 なら 12/7 から）', ds.length === 3 && ds.every((x) => x.d >= '2026-12-07'), ds.map((x) => x.d));
const again = box.csLogPut_(raw, '2026-12-09', [{ id: 'ws', kinds: ['ok'] }]);
const da = box.csLogDays_(again, '2026-12-09');
t('同じ日にもう一度確かめると今日の分を上書きする（2つにしない）', da.filter((x) => x.d === '2026-12-09').length === 1 && JSON.stringify(da[0].r) === '{"ws":["ok"]}', da[0]);
t('先の日付（端末の時計のずれ）は使わない', box.csLogDays_(box.csLogPut_('', '2026-12-20', rows), today).length === 0);
const bad = (o) => box.csLogDays_(JSON.stringify(o), today);
const okDay = { d: today, r: { ws: ['ok'] } };
t('壊れた控えは全部使わない（版・印・形・知らない系統・知らない種類・日付の重なり・8日以上）',
  bad({ v: 2, csh: true, at: today, days: [okDay] }) === null &&
  bad({ v: 1, at: today, days: [okDay] }) === null &&
  bad({ v: 1, csh: true, at: today, days: {} }) === null &&
  bad({ v: 1, csh: true, at: today, days: [{ d: today, r: { zz: ['ok'] } }] }) === null &&
  bad({ v: 1, csh: true, at: today, days: [{ d: today, r: { ws: ['bad'] } }] }) === null &&
  bad({ v: 1, csh: true, at: today, days: [{ d: today, r: { ws: [] } }] }) === null &&
  bad({ v: 1, csh: true, at: today, days: [{ d: today, r: [] }] }) === null &&
  bad({ v: 1, csh: true, at: today, days: [okDay, okDay] }) === null &&
  bad({ v: 1, csh: true, at: today, days: Array.from({ length: 8 }, (_, i) => ({ d: '2026-12-0' + (i + 1), r: {} })) }) === null &&
  box.csLogDays_('{壊れ', today) === null);
t('壊れた控えの上には今日の分だけを作り直す', JSON.parse(box.csLogPut_('{壊れ', today, rows)).days.length === 1);
t('知らない系統・知らない種類は控えに書かない', JSON.stringify(JSON.parse(box.csLogPut_('', today, [{ id: 'zz', kinds: ['ok'] }, { id: 'ws', kinds: ['reach', 'secret'] }])).days[0].r) === '{"ws":["reach"]}');
t('年をまたいでも7日で数える', box.csLogDays_(box.csLogPut_('', '2026-12-28', rows), '2027-01-03').length === 1 && box.csLogDays_(box.csLogPut_('', '2026-12-27', rows), '2027-01-03').length === 0);

console.log('\n— 3. 控えに中身を入れない —');
{
  const TOK = 'TOKEN-SENTINEL-架空', URL = 'https://script.google.com/macros/s/ZZZ/exec';
  const rs = [
    { s: { id: 'analyzer' }, res: J('analyzer', ping({ ok: true, server: 'shiftanalyzer-gas', role: 'rw', codeVersion: '2026-10-06.1', token: TOK })) },
    { s: { id: 'ws' }, res: J('ws', { reach: 'offline', msg: URL + ' ' + TOK }) },
    { s: { id: 'adm' }, res: J('adm', ping({ ok: true, server: 'silverunix-admission', codeVersion: '2026-10-29.1', readRole: 'on', authUrl: 'https://example.invalid/AUTH' }), ADMIN) }
  ];
  for (const k of Object.keys(store)) delete store[k];
  box.deviceRole = 'office';
  const kept = box.csHealthRecord_({ login: ADMIN, rows: rs });
  const s = store.cs_health_log || '';
  t('残せた（true）・一覧を描き直す', kept === true && box.rendered > 0 && s.length > 0);
  t('合言葉・URL・版の番号・答えの中身が入らない', s.indexOf(TOK) < 0 && s.indexOf('http') < 0 && s.indexOf('2026-10-06') < 0 && s.indexOf('2026-10-29') < 0 && s.indexOf('AUTH') < 0 && !/架空/.test(s), s);
  t('入るのは日付・系統・結果の種類だけ', /^\{"v":1,"csh":true,"at":"\d{4}-\d{2}-\d{2}","days":\[\{"d":"\d{4}-\d{2}-\d{2}","r":\{"analyzer":\["ver"\],"ws":\["reach"\],"adm":\["ok"\]\}\}\]\}$/.test(s), s);
}

console.log('\n— 4. 控えに残す時の守り —');
{
  const rs = [{ s: { id: 'ws' }, res: J('ws', { reach: 'offline' }) }];
  for (const k of Object.keys(store)) delete store[k];
  box.deviceRole = 'field';
  t('現場の端末では残さない', box.csHealthRecord_({ login: OFFICE, rows: rs }) === false && !store.cs_health_log);
  box.deviceRole = 'office';
  t('ログインしていない時は残さない（読めないを偽って残さない）', box.csHealthRecord_({ login: { ok: false, role: '' }, rows: rs }) === false && !store.cs_health_log);
  t('現場のアカウントでは残さない', box.csHealthRecord_({ login: FIELD, rows: rs }) === false && !store.cs_health_log);
  t('確かめる系統が無い時は残さない', box.csHealthRecord_({ login: OFFICE, rows: [], none: true }) === false && !store.cs_health_log);
  t('ログインを確かめられない（時間切れ）時は残す（読むは「確かめられない」になる）', box.csHealthRecord_({ login: { ok: null, role: '' }, rows: rs }) === true && !!store.cs_health_log);
  box.localStorage.setItem = () => { throw new Error('QuotaExceeded'); };
  t('書けない時は false で、例外を外に出さない', box.csHealthRecord_({ login: OFFICE, rows: rs }) === false);
  box.localStorage.setItem = (k, v) => { store[k] = String(v); };
}

console.log('\n— 5. メニューの札 —');
{
  const b = INDEX.indexOf('/* DUE_TEXT_BEGIN'), e = INDEX.indexOf('/* DUE_TEXT_END */');
  const mb = { console, JSON, Date, Object, Array };
  vm.createContext(mb);
  vm.runInContext(INDEX.slice(b, e), mb);
  const put = (d, r) => box.csLogPut_('', d, r);
  const two = put('2026-12-13', [{ id: 'ws', kinds: ['reach'] }, { id: 'tp', kinds: ['read', 'write'] }, { id: 'master', kinds: ['ok'] }, { id: 'haiben', kinds: ['unk'] }, { id: 'weight', kinds: ['none'] }]);
  t('管理者: 食い違いのある系統の数（2系統・確かめられない・入っていないは数えない）', mb.dueText(two, '2026-12-13', 'admin') === '接続の食い違い2系統（12/13時点）', mb.dueText(two, '2026-12-13', 'admin'));
  t('事務所・現場・ログインなしには出さない', mb.dueText(two, '2026-12-13', 'office') === '' && mb.dueText(two, '2026-12-13', 'field') === '' && mb.dueText(two, '2026-12-13', null) === '');
  /* 2026-12-15: 12/14 は月曜で、12/13 は先週の分。今日の食い違いの数には入れず、先週のまとめ（cs_fix_week_test.js）の1行にだけ出る */
  t('いちばん新しい日の分だけを数える（前の日の食い違いは今日の数に入れない・先週の分はまとめの1行だけ）', mb.dueText(box.csLogPut_(two, '2026-12-14', [{ id: 'ws', kinds: ['ok'] }]), '2026-12-14', 'admin') === '先週の食い違い 2件・直った 1件', mb.dueText(box.csLogPut_(two, '2026-12-14', [{ id: 'ws', kinds: ['ok'] }]), '2026-12-14', 'admin'));
  t('同じ週の中なら前の日の食い違いは数えない', mb.dueText(box.csLogPut_(box.csLogPut_('', '2026-12-15', [{ id: 'ws', kinds: ['reach'] }]), '2026-12-16', [{ id: 'ws', kinds: ['ok'] }]), '2026-12-16', 'admin') === '');
  t('食い違い0は出さない', mb.dueText(put('2026-12-13', [{ id: 'ws', kinds: ['ok'] }]), '2026-12-13', 'admin') === '');
  t('前の日の分なら「m/d時点」を付けて出す', mb.dueText(two, '2026-12-15', 'admin') === '接続の食い違い2系統（12/13時点）');
  t('7日より前の分は出さない', mb.dueText(two, '2026-12-20', 'admin') === '' && mb.dueText(two, '2026-12-19', 'admin') !== '');
  t('先の日付は出さない', mb.dueText(two, '2026-12-12', 'admin') === '');
  const o = JSON.parse(two);
  const broken = (f) => { const c = JSON.parse(JSON.stringify(o)); f(c); return mb.dueText(JSON.stringify(c), '2026-12-13', 'admin'); };
  t('形が違えば出さない（知らない系統・知らない種類・印・at の日が無い・8日以上）',
    broken((c) => { c.days[0].r.zz = ['reach']; }) === '' && broken((c) => { c.days[0].r.ws = ['boom']; }) === '' &&
    broken((c) => { c.csh = 1; }) === '' && broken((c) => { c.at = '2026-12-12'; }) === '' &&
    broken((c) => { c.days = Array.from({ length: 8 }, () => c.days[0]); }) === '' && mb.dueText('{壊れ', '2026-12-13', 'admin') === '');
  const sysKeys = (re) => Object.keys(vm.runInNewContext('(' + grab(re[0], re[1]).replace(/^var [A-Z_]+ = /, '').replace(/;$/, '') + ')'));
  t('系統の表が接続設定と同じ', JSON.stringify(sysKeys([INDEX, /var CSH_SYS = \{[^}]*\};/])) === JSON.stringify(sysKeys([src, /var CS_LOG_SYS = \{[^}]*\};/])));
  t('結果の種類の表が接続設定と同じ', JSON.stringify(sysKeys([INDEX, /var CSH_KIND = \{[^}]*\};/])) === JSON.stringify(sysKeys([src, /var CS_LOG_KIND = \{[^}]*\};/])) &&
    JSON.stringify(sysKeys([INDEX, /var CSH_NG = \{[^}]*\};/])) === JSON.stringify(sysKeys([src, /var CS_LOG_NG = \{[^}]*\};/])));
  t('系統の表は接続設定の系統（SYSTEMS）とそろう', JSON.stringify((src.slice(src.indexOf('var SYSTEMS = ['), src.indexOf('\n];', src.indexOf('var SYSTEMS = ['))).match(/^  \{ id:'([a-z]+)', title:/gm) || []).map((x) => x.match(/'([a-z]+)'/)[1])) === JSON.stringify(sysKeys([src, /var CS_LOG_SYS = \{[^}]*\};/])));
  t('接続設定のタイルに札の鍵 cs_health_log を付ける', /"href": "connection-settings\.html",[\s\S]{0,120}"due": "cs_health_log"/.test(INDEX));
  t('メニューはこの控えを読むだけ（鍵の一覧に載せ、書かない）', /接続の確かめの控え cs_health_log/.test(INDEX) && !/setItem\(\s*['"]cs_health_log/.test(INDEX) && !/setItem/.test(AUTO));
  t('メニューは、ログインを確かめた（ok）時だけ役割を覚えて部品を呼び、ログアウトで忘れる', /if \(kind === 'ok'\) \{ csAutoRole = role; csAutoTry\(\); \} else if \(kind === 'out'\) csAutoRole = null;/.test(INDEX));
  t('終わったら札だけ付け直す（組み直さない）', /SUCsHealthAuto\.maybe\(csAutoRole, function \(\) \{ refreshDue\(\); \}\)/.test(INDEX) && !/SUCsHealthAuto\.maybe\([^)]*rebuild/.test(INDEX));
  t('「戻る」で戻った時は、ログインを確かめ直す前の役割で開かない（メニュー自身の pageshow で部品を呼ばない）', !/pageshow[^\n]*csAutoTry/.test(INDEX));
  t('鍵の一覧に cs_health_try も載せる（メニューは書かない）', /回し始めた時刻 cs_health_try/.test(INDEX) && !/setItem\(\s*['"]cs_health_try/.test(INDEX));
  t('接続設定は部品の need で回すかを決め、回し始めた時刻を数字だけで書く', /SUCsHealthAuto\.need\(lsGetStr\(CS_LOG_KEY\), today, lsGetStr\(CS_TRY_KEY\), Date\.now\(\)\)/.test(src) &&
    /localStorage\.setItem\(CS_TRY_KEY, String\(Date\.now\(\)\) \+ \(again \? 'r' : ''\)\)/.test(src) && /var CS_TRY_KEY = 'cs_health_try';/.test(src) && /<script src="su-cs-health-auto\.js\?v=\d{4}-\d{2}-\d{2}"><\/script>/.test(src));
  t('隠したフレームの時は画面を開いた速さに数えない', /if\(!csAutoMode_\(\)\)\{ try\{ if\(window\.SUPerf\) SUPerf\.ready\(\); \}catch\(e\)\{\} \}/.test(src) && (src.match(/SUPerf\.ready\(\)/g) || []).length === 1);
  t('メニューが部品を読み込む（版つき）', /<script src="su-cs-health-auto\.js\?v=\d{4}-\d{2}-\d{2}"><\/script>/.test(INDEX));
}

console.log('\n— 6. メニューの部品 —');
function autoBox(opt) {
  opt = opt || {};
  const ls = Object.assign({}, opt.ls || {});
  const listeners = [], timers = [], frames = [];
  const body = { appendChild(f) { frames.push(f); f.parentNode = body; f.contentWindow = { id: 'child' }; }, removeChild(f) { const i = frames.indexOf(f); if (i >= 0) frames.splice(i, 1); f.parentNode = null; } };
  const doc = {
    body, documentElement: { classList: { contains: (c) => !!opt.isField && c === 'is-field' } },
    createElement: () => ({ setAttribute(k, v) { this['attr_' + k] = v; } })
  };
  const w = {
    addEventListener: (n, fn) => listeners.push([n, fn]),
    removeEventListener: (n, fn) => { const i = listeners.findIndex((x) => x[1] === fn); if (i >= 0) listeners.splice(i, 1); }
  };
  const ctx = {
    window: w, document: doc, location: { origin: 'https://example.invalid' }, Promise, Date: opt.Date || Date, JSON,
    localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: () => { throw new Error('書かない約束'); } },
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clearTimeout: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(AUTO, ctx);
  return { A: w.SUCsHealthAuto, frames, listeners, timers, fire: (e) => listeners.filter((x) => x[0] === 'message').forEach((x) => x[1](e)) };
}
{
  const ymd = (() => { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); })();
  const T = autoBox();
  t('need: 控えが無い・壊れている・前の日 → 回す／今日の分がある → 回さない',
    T.A.need(null, '2026-12-13') === true && T.A.need('{壊', '2026-12-13') === true && T.A.need('{"v":1,"csh":true,"at":"2026-12-12"}', '2026-12-13') === true &&
    T.A.need('{"v":1,"csh":true,"at":"2026-12-13"}', '2026-12-13') === false && T.A.need(null, 'x') === false);
  const N0 = new Date(2026, 11, 13, 9, 0).getTime()   /* 端末の時刻（その地方の時刻）で作る。部品は日付を端末の時刻で数えるため */, MIN = 60000;
  const logOf = (r) => JSON.stringify({ v: 1, csh: true, at: '2026-12-13', days: [{ d: '2026-12-13', r }] });
  t('need: 回し始めてから30分の間は、今日の分が無くても回さない（途中で離れた直後に開いた時）',
    T.A.need(null, '2026-12-13', String(N0 - 10 * MIN), N0) === false && T.A.need(null, '2026-12-13', String(N0 - 29 * MIN), N0) === false &&
    T.A.need(null, '2026-12-13', String(N0 - 30 * MIN), N0) === true);
  t('need: 回し始めた時刻が壊れている・先の時刻の時は無いとみなす',
    T.A.need(null, '2026-12-13', 'x', N0) === true && T.A.need(null, '2026-12-13', String(N0 + 5 * MIN), N0) === true && T.A.need(null, '2026-12-13', '-1', N0) === true);
  t('need: 今日の分に「つながらない」があり、回し始めてから60分を過ぎていれば回し直す',
    T.A.need(logOf({ ws: ['reach'] }), '2026-12-13', String(N0 - 61 * MIN), N0) === true &&
    T.A.need(logOf({ ws: ['reach'] }), '2026-12-13', String(N0 - 59 * MIN), N0) === false &&
    T.A.need(logOf({ ws: ['reach'] }), '2026-12-13', null, N0) === true);
  t('need: 今日の分に「つながらない」が無ければ回し直さない（版が違う・読めない・書けないは一時のものでない）',
    T.A.need(logOf({ ws: ['ok'], adm: ['ver'], tp: ['read', 'write'] }), '2026-12-13', String(N0 - 300 * MIN), N0) === false &&
    T.A.need(logOf({}), '2026-12-13', null, N0) === false);
  t('need: 回し直しは1日1回まで（今日の印 r があれば、つながらないが残っても回さない・前の日の印 r は数えない）',
    T.A.need(logOf({ ws: ['reach'] }), '2026-12-13', String(N0 - 120 * MIN) + 'r', N0) === false &&
    T.A.need(logOf({ ws: ['reach'] }), '2026-12-13', String(new Date(2026, 11, 12, 9, 0).getTime()) + 'r', N0) === true);
  t('need: 接続設定のゲートが今日断った（印 x）時は、その日はもう回さない・前の日の印 x は数えない',
    T.A.need(null, '2026-12-13', String(N0 - 300 * MIN) + 'x', N0) === false &&
    T.A.need(null, '2026-12-13', String(new Date(2026, 11, 12, 20, 0).getTime()) + 'x', N0) === true &&
    T.A.need(null, '2026-12-13', String(N0 - 300 * MIN) + 'z', N0) === true);
  t('役割が事務所・管理者でない（現場・ログインなし・分からない）時は開かない',
    ['field', null, 'pending', 'none', undefined].every((r) => autoBox().A.maybe(r) === false) && T.frames.length === 0);
  const F = autoBox({ ls: { su_device_role: 'field' } });
  t('現場の端末では管理者でも開かない', F.A.maybe('admin') === false && F.frames.length === 0);
  const F2 = autoBox({ isField: true });
  t('現場の端末（画面の印）では開かない', F2.A.maybe('admin') === false && F2.frames.length === 0);
  const D = autoBox({ ls: { cs_health_log: JSON.stringify({ v: 1, csh: true, at: ymd, days: [] }) } });
  t('今日の分がある時は開かない', D.A.maybe('admin') === false && D.frames.length === 0);
  const R = autoBox();
  let done = 0;
  t('事務所で今日の分が無い時は隠したフレームを1つ開く', R.A.maybe('office', () => done++) === true && R.frames.length === 1 && R.frames[0].hidden === true &&
    R.frames[0].src === 'connection-settings.html?auto=health' && R.frames[0]['attr_aria-hidden'] === 'true' && R.frames[0].attr_tabindex === '-1', R.frames[0]);
  t('同じページで開いている最中は2回目を開かない', R.A.maybe('admin') === false && R.frames.length === 1);
  t('時間切れの見張りは120秒', R.timers.length === 1 && R.timers[0][1] === 120000);
  R.fire({ origin: 'https://evil.invalid', source: R.frames[0].contentWindow, data: { suCsHealth: 'done' } });
  R.fire({ origin: 'https://example.invalid', source: { id: 'other' }, data: { suCsHealth: 'done' } });
  R.fire({ origin: 'https://example.invalid', source: R.frames[0].contentWindow, data: { suCsHealth: 'hello' } });
  t('ほかの出所・ほかのフレーム・知らない知らせでは外さない', R.frames.length === 1 && done === 0);
  const child = R.frames[0].contentWindow;
  R.fire({ origin: 'https://example.invalid', source: child, data: { suCsHealth: 'done' } });
  t('同じ出所のそのフレームからの知らせで外し、終わりを1回知らせる', R.frames.length === 0 && done === 1);
  R.timers[0][0]();
  t('外した後の時間切れでは2回知らせない', done === 1);
  const L = autoBox();
  let d2 = 0;
  L.A.maybe('admin', () => d2++);
  L.timers[0][0]();
  t('知らせが来ない時は時間切れでフレームを外す', L.frames.length === 0 && d2 === 1 && L.listeners.filter((x) => x[0] === 'message').length === 0);
  {
    let now = new Date(2026, 11, 13, 8, 0).getTime();
    const FDate = new Proxy(Date, { get: (o, k) => (k === 'now' ? () => now : o[k]) });
    const P = autoBox({ Date: FDate });
    let n = 0;
    P.A.maybe('admin', () => n++);
    P.timers[0][0]();
    now += 10 * 60000;
    t('終わった後も同じページでは30分の間は開き直さない', P.A.maybe('admin') === false && P.frames.length === 0);
    now += 25 * 60000;
    t('30分を過ぎれば（日をまたいで開いたまま・戻った時）同じページでも開ける', P.A.maybe('admin') === true && P.frames.length === 1);
    const Q = autoBox({ Date: FDate, ls: { cs_health_try: String(now - 5 * 60000) } });
    t('ほかのページが回し始めて30分の間は開かない（控え cs_health_try）', Q.A.maybe('admin') === false && Q.frames.length === 0);
  }
  t('部品は通信しない・端末に書かない', !/fetch\(|XMLHttpRequest|sendBeacon|setItem|removeItem/.test(AUTO));
}

console.log('\n— 7. 接続設定の自動の道 —');
{
  const auto = cut('csHealthAuto_'), mode = cut('csAutoMode_'), post = cut('csAutoPost_'), run = cut('csHealthRun_'), init = cut('init'), start = cut('startApp_');
  t('隠したフレーム（親がある）で ?auto=health の時だけ', /window\.top!==window\.self/.test(mode) && /location\.search==='\?auto=health'/.test(mode));
  t('知らせは同じ出所の親へ、中身なし（done／skip だけ）', /window\.parent\.postMessage\(\{ suCsHealth: ok \? 'done' : 'skip' \}, location\.origin\)/.test(post));
  t('回すかはメニューと同じ判定（need）で決め、読めない・回さない時は回さない・現場の端末では回さない', /if\(!go\)\{ csAutoPost_\(false\); return; \}/.test(auto) && /catch\(e\)\{ go=false; \}/.test(auto) && /getDeviceRole\(\)==='field'\)\{ csAutoPost_\(false\); return; \}/.test(auto));
  t('ゲートが断った時は印 x を書いて知らせる（控えは残さない）', /function csAutoRefused_\(\)\{\n  try\{ localStorage\.setItem\(CS_TRY_KEY, String\(Date\.now\(\)\) \+ 'x'\); \}catch\(e\)\{\}\n  csAutoPost_\(false\);\n\}/.test(src) &&
    /gateP\.then\(function\(ok\)\{ if\(!ok\) csAutoRefused_\(\); \}, function\(\)\{ csAutoRefused_\(\); \}\)/.test(src));
  t('今日の分がもうある時の回し直しは印 r を付ける', /String\(Date\.now\(\)\) \+ \(again \? 'r' : ''\)/.test(src));
  t('回し始めた時刻を書いてから回す（書けなければ回さない）', auto.indexOf('localStorage.setItem(CS_TRY_KEY') >= 0 && auto.indexOf('localStorage.setItem(CS_TRY_KEY') < auto.indexOf('csHealthRun_(null'));
  t('ボタンと同じ csHealthRun_ を通る（確かめを別に作らない）', /csHealthRun_\(null, function\(ok\)\{ csAutoPost_\(ok\); \}\)/.test(auto));
  t('自動の時は画面を描かず、控えに残せたかだけを返す', /if\(auto\)\{ auto\(kept\); return; \}/.test(run) && /var kept=csHealthRecord_\(all\);/.test(run));
  t('自動の時も、確かめている間に設定が変わったら控えに残さない', /if\(gen!==wizGen && auto\) auto\(false\);[^\n]*\n\s*if\(gen!==wizGen\) return;[^\n]*\n\s*var kept=/.test(run));
  t('自動の時も、ログインだけで使える系統の確かめを待ってから対象を決める', /Promise\.resolve\(wizLiveAll\)[\s\S]*var list=csHealthTargets_\(\)/.test(run));
  t('ゲートを通った後（startApp_ の最後）だけ回す', /if\(csAutoMode_\(\)\) csHealthAuto_\(\);/.test(start) && start.indexOf('csHealthAuto_()') > start.indexOf('wizLiveStart()'));
  t('ゲートを通らない・現場の端末の時は回さずに知らせる', /if\(csAutoMode_\(\)\) gateP\.then\(function\(ok\)\{ if\(!ok\) csAutoRefused_\(\); \}/.test(init) && /\$\('deviceBlock'\)\.classList\.add\('on'\);\s*if\(csAutoMode_\(\)\) csAutoPost_\(false\);/.test(init));
  t('7日分の一覧は文字を el() で入れる（innerHTML なし）・印刷しない', !/innerHTML/.test(cut('csLogRender_')) && /@media print \{ #csHealth \{ display: none !important; \} \}/.test(src) && /<ol id="csHealthLog"/.test(src));
}

console.log('\n' + (fail ? '✗' : '✓') + ' 接続の確かめの毎朝の自動と控え: 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
