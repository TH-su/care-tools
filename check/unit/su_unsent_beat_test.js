/* 端末に24時間以上残った送信待ちを、件数といちばん古い日だけで知らせる部品（su-unsent-beat.js）・数え方（unsent-calc.js の stale）・
   メニューの札（su-undev-badge.js）・「アプリの使える人」の端末の一覧（app-access-devices.js）の試験（2027-01-01 新設・代表者の決定・統合 0294）
   実行: node check/unit/su_unsent_beat_test.js
   守ること:
     A 送る本文は {k, app, un, od} の4つだけ。氏名・種類・中身・時刻・用途・アカウントは入らない
     B 24時間より新しい物・時刻の無い物は数えない。何も無い端末は通信しない。1日1回と、値が変わった時だけ。無くなった時は1回だけ0件
     C 読めない控えがある時は「無くなった」と送らない。スイッチが切・断られた後の6時間は送らない。届かない時は次に送り直す
     D 送信待ちの控えに書かない・消さない。入居申込・調整の控えを読まない。未送信の一覧の画面では動かない
     E 端末の一覧: 件数・古い日・知らせた日を出し、3日以上は赤。形の違う値は出さない
     F メニューの札: 管理者だけ・台数と日付だけ
   架空データだけを使う。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

const NOW = Date.UTC(2026, 11, 31, 16, 0);   // 日本時間 2027-01-01 01:00
const H = 3600000, KEY = '0123456789abcdef0123456789abcdef';
const NAME = '甲野乙子', BODY = '架空の記録の本文';
function env(o) {
  o = o || {};
  const store = Object.assign({ su_device_key: KEY }, o.store || {}), calls = [], touched = [], timers = [], ev = {}, reads = [];
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(o.now || NOW); } static now() { return o.now || NOW; } }
  const ls = {
    get length() { return Object.keys(store).length; }, key: (i) => Object.keys(store)[i] || null,
    getItem: (k) => { reads.push(k); return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: (k, v) => { if (o.full) throw new Error('quota'); touched.push(k); store[k] = String(v); }, removeItem: (k) => { touched.push(k); delete store[k]; }
  };
  const box = {
    localStorage: ls, sessionStorage: { getItem: () => (o.ss || null) }, Date: D, Promise, JSON, Object, Array, String, Number, Math, isFinite, SyntaxError, Error, Uint8Array,
    crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) & 255; return a; } },
    location: { pathname: o.path || '/care-tools/weight-record.html' },
    document: { hidden: false, addEventListener: (n, f) => { ev[n] = f; }, createElement: () => ({}), head: { appendChild: (s) => { box.asked = s.src; vm.runInContext(read('unsent-calc.js'), box); s.onload(); } } },
    addEventListener: (n, f) => { ev[n] = f; }, setTimeout: (f, ms) => timers.push([f, ms]), setInterval: (f, ms) => timers.push([f, ms, 'i']),
    fetch: (url, init) => {
      calls.push({ url, init });
      if (/su-backend\.json$/.test(url)) return Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: { device_seen: o.flag !== false } }) });
      if (o.net === false) return Promise.reject(new Error('net'));
      return Promise.resolve({ ok: (o.status || 200) < 300, status: o.status || 200 });
    }
  };
  box.window = box; vm.createContext(box); vm.runInContext(read('su-unsent-beat.js'), box);
  if (o.source) box.SUUnsentSource = o.source;
  box.SUUnsentBeat.start(o.base || '');
  const posts = () => calls.filter((c) => c.init && c.init.method === 'POST').map((c) => JSON.parse(c.init.body));
  return { box, store, calls, touched, timers, ev, reads, posts, run: () => box.SUUnsentBeat.run(), at: (n) => { o.now = n; }, set: (k, v) => { o[k] = v; } };
}
const wq = (...ats) => JSON.stringify(ats.map((at) => ({ action: 'saveRecord', at, name: NAME, data: { note: BODY, name: NAME } })));

(async () => {
  console.log('— A・B 送る物と時 —');
  let e = env({ store: { wtmgr_pq_v1: wq(NOW - 80 * H, NOW - 25 * H, NOW - 23 * H) } });
  t('24時間以上の2件だけを数え、4つだけを送る', (await e.run()) === 'sent' && JSON.stringify(e.posts()) === JSON.stringify([{ k: KEY, app: 'ct', un: 2, od: '2026-12-28' }]), e.posts());
  t('本文・住所に氏名・本文・種類・時刻が出ない', !e.calls.some((c) => (c.url + JSON.stringify(c.init || {})).match(new RegExp(NAME + '|' + BODY + '|saveRecord|体重|T\\d\\d:'))));
  t('同じ日に同じ値なら通信しない', (await e.run()) === 'none' && e.posts().length === 1 && e.calls.length === 2);
  e.store.wtmgr_pq_v1 = wq(NOW - 25 * H);
  t('件数か日付が変わったら送る', (await e.run()) === 'sent' && e.posts()[1].un === 1 && e.posts()[1].od === '2026-12-31', e.posts());
  e.at(NOW + 24 * H);
  t('次の日にもう1回送る', (await e.run()) === 'sent' && e.posts().length === 3);
  delete e.store.wtmgr_pq_v1;
  t('無くなった時に0件を1回だけ送る', (await e.run()) === 'sent' && JSON.stringify(e.posts()[3]) === JSON.stringify({ k: KEY, app: 'ct', un: 0, od: null }) && (await e.run()) === 'none' && e.posts().length === 4);
  e = env({});
  t('何も残っていない端末は通信しない', (await e.run()) === 'none' && e.calls.length === 0);
  e = env({ store: { wtmgr_pq_v1: wq(NOW - 2 * H), ws_master_unsent_v1: '1' } });
  t('24時間より新しい物・時刻の無い物だけなら通信しない', (await e.run()) === 'none' && e.calls.length === 0);

  console.log('— C 送らない時 —');
  e = env({ store: { wtmgr_pq_v1: '{壊れた', su_unsent_sent_ct: '2026-12-31|2|2026-12-28' } });
  t('読めない控えがある時は「無くなった」と送らない', (await e.run()) === 'none' && e.posts().length === 0);
  e = env({ store: { 'shiftapp:v1:_meta': '\u0001xx', su_unsent_sent_ct: '2026-12-31|2|2026-12-28' } });
  t('縮めてあって数えられないシフト作成の控えは、0件の知らせを止めない', (await e.run()) === 'sent' && e.posts()[0].un === 0);
  e = env({ flag: false, store: { wtmgr_pq_v1: wq(NOW - 80 * H) } });
  t('スイッチが切なら送らない', (await e.run()) === 'off' && e.posts().length === 0);
  e = env({ status: 429, store: { wtmgr_pq_v1: wq(NOW - 80 * H) } });
  t('断られたら「知らせた」と控えず、6時間は送らない', (await e.run()) === 'refused' && e.store.su_unsent_sent_ct === '?|1|2026-12-28' && (await e.run()) === 'wait' && e.posts().length === 1);
  e.at(NOW + 7 * H); e.set('status', 200);
  t('6時間の後は送り直す', (await e.run()) === 'sent' && !e.store.su_unsent_refused_ct);
  e = env({ net: false, store: { wtmgr_pq_v1: wq(NOW - 80 * H) } });
  t('届かない時は例外を出さず、次の回に送り直す', (await e.run()) === 'error' && (e.set('net', true), (await e.run()) === 'sent'));
  e = env({ net: false, store: { wtmgr_pq_v1: wq(NOW - 80 * H) } }); await e.run(); delete e.store.wtmgr_pq_v1; e.set('net', true);
  t('答えが届く前に切れた後で送り終えても、0件を知らせる', (await e.run()) === 'sent' && e.posts()[1].un === 0);
  e = env({ full: true, store: { wtmgr_pq_v1: wq(NOW - 80 * H) } });
  t('控えられない端末（容量不足）は送らない', (await e.run()) === 'nostore' && e.posts().length === 0);
  e = env({ store: { apc2_sync_q: JSON.stringify({ v: 1, q: { 'R-9901': new Date(NOW - 90 * H).toISOString() } }) } });
  t('貼り薬の設定は数えない（残った日数を偽ることがあるため）', (await e.run()) === 'none' && e.calls.length === 0);
  t('動作の速さの記録の画面では動かない', env({ path: '/care-tools/perf-report.html' }).timers.length === 0);

  console.log('— D 控えに触らない・読まない —');
  e = env({ store: { wtmgr_pq_v1: wq(NOW - 80 * H), su_device_role: 'office' } });
  await e.run();
  t('書くのは知らせた控えと断られた時刻だけ', e.touched.every((k) => /^su_unsent_(sent|refused)_ct$/.test(k)), e.touched);
  t('入居申込・調整の控えを読まない', !e.reads.some((k) => /adm|chousei|flow/i.test(k)), e.reads);
  t('知らせた控えは日付と件数だけ', e.store.su_unsent_sent_ct === '2027-01-01|1|2026-12-28', e.store.su_unsent_sent_ct);
  t('未送信の一覧の画面では動かない', env({ path: '/care-tools/unsent.html' }).timers.length === 0);
  t('最初は6秒待ち、その後は1時間ごと（知らせた後は5分ごと）', e.timers.map((x) => x[1]).join() === '6000,3600000,300000');
  e = env({ base: 'https://example.test/care-tools/', source: { app: 'cl', list: () => ({ ats: [NOW - 50 * H], bad: false }) } });
  t('隣のアプリは自分の数え方で送る（care-tools の置き場のスイッチを読む）', (await e.run()) === 'sent' && e.posts()[0].app === 'cl' && e.calls[0].url === 'https://example.test/care-tools/su-backend.json' && !e.box.asked);
  t('数え方を置いていない隣のアプリでは何もしない', (await env({ base: 'https://example.test/care-tools/' }).run()) === 'nosource');
  t('知らないアプリの名前は使わない', (await env({ base: 'x/', source: { app: 'zz', list: () => ({ ats: [1] }) } }).run()) === 'nosource');
  t('数え方が例外を投げても外に出さない', (await env({ base: 'x/', source: { app: 'hb', list: () => { throw new Error('x'); } } }).run()) === 'error');

  console.log('— E 端末の一覧 —');
  function node(tag) {
    const n = { tag, className: '', children: [], _t: '', hidden: false, listeners: {} };
    n.classList = { add: (c) => { n.className += ' ' + c; }, toggle() {} };
    n.appendChild = (c) => { n.children.push(c); return c; }; n.addEventListener = () => {};
    Object.defineProperty(n, 'textContent', { get: () => n._t + n.children.map((c) => c.textContent).join(''), set: (v) => { n._t = String(v); n.children = []; } });
    n.scrollIntoView = () => { n.scrolled = true; };
    return n;
  }
  async function admin(rows, hash) {
    const els = {}; ['dv-msg', 'dv-list', 'dv-unsent', 'v-devices'].forEach((i) => { els[i] = node(i); });
    const A = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: 'admin' }), client: () => ({ rpc: () => Promise.resolve({ data: { ok: true, today: '2027-01-01', rows } }) }) };
    const w = { SUAuth: A, document: { getElementById: (i) => els[i], createElement: node }, location: { hash: hash || '' }, addEventListener() {}, fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: { device_role: true } }) }), Promise, Date, JSON, Object, Array, String, Math, Error };
    w.window = w; vm.createContext(w); vm.runInContext(read('app-access-devices.js'), w);
    for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
    return els;
  }
  const row = (c, x) => Object.assign({ key: c.repeat(32), seenRole: 'field', login: false, lastDay: '2026-12-31', role: null, label: '', updatedAt: null, unsent: null, unsentOldest: null, unsentDay: null, unsentApps: null }, x);
  let v = await admin([row('a'), row('b', { unsent: 1, unsentOldest: '2026-12-30', unsentDay: '2027-01-01', unsentApps: [{ app: 'hb', n: 1 }] }),
    row('c', { unsent: 8, unsentOldest: '2026-12-29', unsentDay: '2026-12-31', unsentApps: [{ app: 'cl', n: 5 }, { app: 'ct', n: 3 }] })], '#v-devices');
  t('合計の1行「n台・いちばん古い日」と3日以上の台数', v['dv-unsent'].textContent === '未送信が残っている端末 2台・いちばん古い日 2026-12-29（3日以上残っている端末 1台）' && /dv-red/.test(v['dv-unsent'].className) && !v['dv-unsent'].hidden, v['dv-unsent'].textContent);
  const lis = v['dv-list'].children, un = (li) => li.children.find((c) => /dv-un/.test(c.className));
  t('古い順に先頭へ並び、件数・日付・アプリの内訳・知らせた日を出す', un(lis[0]).textContent === '未送信 8件・いちばん古い日 2026-12-29（3日前）ケアログ 5件・介護ツール 3件。最後に知らせた日 2026-12-31' && !un(lis[2]), un(lis[0]).textContent);
  t('ちょうど3日は赤・2日は赤にしない', /dv-red/.test(un(lis[0]).className) && !/dv-red/.test(un(lis[1]).className));
  t('未送信の一覧の画面から来た時は欄まで送る', v['v-devices'].scrolled === true);
  v = await admin([row('a')]);
  t('0台の時は「知らせてきた端末はありません」（赤にしない）', /知らせてきた端末はありません/.test(v['dv-unsent'].textContent) && !/dv-red/.test(v['dv-unsent'].className));
  v = await admin([row('a', { unsent: '8', unsentOldest: '<b>' }), row('b', { unsent: 2, unsentOldest: '2026/12/01' })]);
  t('形の違う値は出さない', v['dv-list'].children.every((li) => !un(li)));
  const old = row('a'); ['unsent', 'unsentOldest', 'unsentDay', 'unsentApps'].forEach((k) => delete old[k]);
  v = await admin([old]);
  t('データベースが前の形の時は、合計の行を出さない', v['dv-unsent'].hidden === true && v['dv-list'].children.length === 1);

  console.log('— F メニューの札 —');
  let opt = null; const w = { SUTileBadge: { make: (o) => { opt = o; return { start() {}, apply() {} }; } } };
  vm.runInNewContext(read('su-undev-badge.js'), { window: w });
  t('管理者だけ・数だけの口・未送信の一覧のタイル・現場の端末に出さない・.due でない', opt.href === 'unsent.html' && JSON.stringify(opt.roles) === '["admin"]' && opt.rpc === 'device_unsent_summary' && !opt.fieldOk && !opt.due && opt.cls === 'undevdue');
  t('札の文', opt.text({ ok: true, devices: 2, oldest: '2026-12-28' }) === '未送信が残っている端末 2台・いちばん古い日 12/28');
  t('0台・形の違う答えは出さない', [null, {}, { ok: true, devices: 0, oldest: null }, { ok: true, devices: 2, oldest: 'x' }, { ok: true, devices: 1.5, oldest: '2026-12-28' }, { ok: false, devices: 2, oldest: '2026-12-28' }].every((d) => opt.text(d) === ''));

  console.log('— G 組み込み —');
  const IDX = read('index.html'), NAV = read('su-appnav.js'), UN = read('unsent.html');
  t('メニューは札の部品を先読みと同じ版で読み、開始と付け直しを呼ぶ', (IDX.match(/su-undev-badge\.js\?v=2027-01-01/g) || []).length === 2 && /SUUndevBadge\.start\(main\)/.test(IDX) && /SUUndevBadge\.apply\(main\)/.test(IDX));
  t('メニューは知らせる部品・数える部品を読まない', !/<script[^>]+(su-unsent-beat|unsent-calc)\.js/.test(IDX));
  t('知らせる部品は右上の丸の部品だけが読む（一覧を読めない画面では読まない）', /if \(!menuOnly && !window\.SUUnsentBeat\)/.test(NAV) && !/su-unsent-beat/.test(UN));
  t('読む版が今の版とそろう', /unsent-calc\.js\?v=([0-9.-]+)/.exec(read('su-unsent-beat.js'))[1] === /<script src="unsent-calc\.js\?v=([0-9.-]+)"/.exec(UN)[1]);
  t('公開の許可に2つの部品がある', ['!/su-unsent-beat.js', '!/su-undev-badge.js'].every((x) => read('.gitignore').split('\n').includes(x)));
  t('知らせる部品は画面に出さない・console に出さない', !/console\.|innerHTML|alert\(/.test(read('su-unsent-beat.js').replace(/\/\*[\s\S]*?\*\//g, '')));

  console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
