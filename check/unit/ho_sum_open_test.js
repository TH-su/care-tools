/* 申送ビューアの「元を必ず読む」の印と、要約の後に元の記録を開いた割合（ho-sum.js・ho-sum-calc.js・2026-12-18 本人指示）の試験
   実行: node check/unit/ho_sum_open_test.js
   守りたいこと:
     1. 元の記録（AI の文ではない）に決まった語（転倒・発熱・受診・薬の変更など）があれば、要約の上に「元を必ず読む」の印を出す。AI が要約から落としても出る
     2. 印の記録を全部開くまで「未読」。全部開いたら「既読」。既読はメモリだけ
     3. 端末の中で月ごとに数える: 要約を出した回数・元を開いた回数（要約ごとに1回）・印のあった回数・そのうち既読の回数。数だけを残す
     4. 崩れた控えは捨てて作り直す。残す月は24か月まで
     5. 管理者にだけ月ごとの数を出す（事務所には出さない）。現場の端末では数えない・箱を出さない
     6. console に出さない。押す所は 44px 以上。画面は2つの部品を同じ版で読む
   ★氏名・記録はすべて架空。DOM は小さな偽物で動かす。 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

function el(tag) {
  const o = {
    tag, children: [], attrs: {}, className: '', parentNode: null, listeners: {}, disabled: false, _text: '',
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    appendChild(c) { c.parentNode = o; o.children.push(c); return c; },
    replaceChild(n, old) { const i = o.children.indexOf(old); if (i >= 0) { o.children[i] = n; n.parentNode = o; old.parentNode = null; } return old; },
    setAttribute(k, v) { o.attrs[k] = String(v); }, hasAttribute(k) { return k in o.attrs; },
    addEventListener(k, f) { (o.listeners[k] = o.listeners[k] || []).push(f); },
    click() { (o.listeners.click || []).forEach(f => f()); },
    scrollIntoView() { o.scrolled = (o.scrolled || 0) + 1; }, focus() { }, offsetWidth: 1
  };
  Object.defineProperty(o, 'textContent', { get() { return o._text + o.children.map(c => c.textContent).join(''); }, set(v) { o._text = String(v); o.children = []; } });
  return o;
}
function textNode(s) { return { textContent: String(s), children: [] }; }
function all(node, pred, out = []) { if (!node || !node.children) return out; if (pred(node)) out.push(node); node.children.forEach(c => all(c, pred, out)); return out; }
const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };

function world(opt) {
  opt = opt || {};
  const store = Object.assign({}, opt.store || {}), writes = [], logs = [], pending = [];
  if (opt.field) store.su_device_role = 'field';
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { writes.push(k); store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: 'ok', role: opt.role || 'office' }),
    client: () => ({
      functions: { invoke: () => new Promise(res => pending.push(res)) },
      rpc: (name) => Promise.resolve(name === 'ho_sum_fb_get' ? { data: { ok: true, strict: [] } } : { data: { ok: true } })
    })
  };
  const box = {
    window: null, document: { createElement: el, createTextNode: textNode, scripts: [], head: el('head') },
    localStorage: ls, sessionStorage: { getItem: () => null, setItem: k => writes.push('ss:' + k) },
    SUAuth, console: { log: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) },
    setTimeout, clearTimeout, Promise, JSON, Object, String, Number, Math, Array, Date, Error, WeakMap
  };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ho-sum-calc.js'), 'utf8'), box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ho-sum.js'), 'utf8'), box);
  return { box, store, writes, logs, pending, HoSum: box.HoSum, C: box.HoSumCalc };
}

/* 架空の方の記録。2つ目（転倒）と3つ目（処方変更）が印の記録。AI の答えは転倒の記録を要約から落とす */
const ROWS = [
  { kind: 'resident', name: '甲野 一郎', date: '2026-12-01', time: '09:00', shift: 'day', body: '朝食8割摂取。' },
  { kind: 'resident', name: '甲野 一郎', date: '2026-12-02', time: '03:10', shift: 'night', body: '居室で転倒あり。外傷なし。' },
  { kind: 'resident', name: '甲野 一郎', date: '2026-12-03', time: '14:00', shift: 'day', body: '往診で処方変更あり。' }
];
const PLAIN_ROWS = [{ kind: 'resident', name: '甲野 一郎', date: '2026-12-01', time: '09:00', shift: 'day', body: '朝食8割摂取。' }];
function mkCtx(rows, stamp, nodes) {
  return { key: '甲野一郎', name: '甲野 一郎', kana: 'こうの いちろう', dup: 1, rows, others: [], stamp: stamp || 's1',
           nodeOf: r => (nodes ? nodes.get(r) || null : null) };
}
function nodesFor(rows) { const m = new WeakMap(); rows.forEach(r => { const e = el('div'); e.className = 'ev'; m.set(r, e); }); return m; }
const reply = items => ({ data: { ok: true, status: 200, data: { content: [{ type: 'text', text: JSON.stringify({ items }) }] } } });
const ANSWER = [{ text: '朝食8割摂取。', refs: [1] }, { text: '往診で処方変更あり。', refs: [3] }];
const PLAIN_ANSWER = [{ text: '朝食8割摂取。', refs: [1] }];

function mount(W, c) { const host = el('div'); const p = W.HoSum.panel(c); if (p) host.appendChild(p); return host; }
const cls = (h, c) => all(h, n => n.className === c);
async function summarize(W, host, items) {
  cls(host, 'hsum-go')[0].click(); await tick();
  W.pending[W.pending.length - 1](reply(items)); await tick();
}
function counts(W, month) { const o = JSON.parse(W.store.hosum_open_stats || '{"m":{}}'); return o.m[month] || null; }
const NOW = (() => { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); })();

(async () => {
  console.log('1. 決まった語（純関数）');
  {
    const { C } = world();
    t('転倒・転落・尻もち・転んで・座り込み', ['転倒した', '転落', '尻もちをついた', '居室で転んでいた', '床に座り込んでいた'].every(s => C.mustWords(s).join() === '転倒'));
    t('発熱・熱発・微熱・熱あり', ['夕方に熱発', '発熱あり', '微熱あり', '夜間37.9度の熱あり'].every(s => C.mustWords(s).join() === '発熱'));
    t('受診・救急・搬送・入院・通院', ['受診', '救急要請', '搬送した', '入院となる', '病院へ通院'].every(s => C.mustWords(s).join() === '受診'));
    t('薬の変更（処方変更・減薬・誤薬・〇〇剤変更・中止・減量・変わった）', ['薬の変更あり', '処方変更', '処方 の 変更', '減薬', '誤薬', '眠剤変更', '下剤中止', 'マグミット減量', '薬が変わった', '処方が変わった'].every(s => C.mustWords(s).join() === '薬の変更'));
    t('薬と関係の無い中止・介助には付けない', ['入浴中止', '服薬介助済み', '体温36.5度'].every(s => C.mustWords(s).length === 0));
    t('体温を数字だけで書いた 37.5 以上は発熱', ['KT38.2℃ クーリング', '体温38.5度', 'BT 37.6'].every(s => C.mustWords(s).join() === '発熱') && C.mustWords('KT37.4℃').length === 0);
    t('かなの転倒・薬をやめる・新しい薬が出た', C.mustWords('ころんでいた').join() === '転倒' && C.mustWords('こけていた').join() === '転倒'
      && C.mustWords('薬をやめる').join() === '薬の変更' && C.mustWords('新しい薬が出た').join() === '薬の変更');
    t('別の行の中止を薬の変更と読まない', C.mustWords('下剤内服\n入浴中止').length === 0 && C.mustWords('下剤内服\r\n入浴中止').length === 0);
    t('食事の量・服薬の後の開始・救急箱には付けない', ['主食を減量', '食事量増量', '服薬後に食事開始', '救急箱補充'].every(s => C.mustWords(s).length === 0),
      ['主食を減量', '食事量増量', '服薬後に食事開始', '救急箱補充'].map(s => C.mustWords(s)));
    t('全角・空白をそろえて照らす', C.mustWords('転　倒').join() === '転倒');
    t('複数の区分を並べる', C.mustWords('転倒後に受診').join('・') === '転倒・受診');
    t('語の無い記録には付けない', C.mustWords('朝食8割摂取。KT36.5℃').length === 0 && C.mustWords(null).length === 0);
    const m = C.mustRead(ROWS.slice().reverse());
    t('印の記録を日時の順に返す（区分の名前つき）', m.length === 2 && m[0].row === ROWS[1] && m[0].labels.join() === '転倒' && m[1].row === ROWS[2] && m[1].labels.join() === '受診,薬の変更');
    t('行が無い時は空', C.mustRead(null).length === 0);
  }

  console.log('2. 月ごとの数（純関数）');
  {
    const { C } = world();
    let s = C.statsAdd(null, '2026-12', 's');
    s = C.statsAdd(s, '2026-12', 'o');
    t('足した数を読める', JSON.stringify(C.statsParse(s).m['2026-12']) === '{"s":1,"o":1,"ms":0,"md":0}');
    t('崩れた控えは空から作り直す', C.statsParse('{壊れ').m && Object.keys(C.statsParse('{壊れ').m).length === 0 && C.statsAdd('{壊れ', '2026-12', 's') !== null);
    t('形の違う月・数は捨てる', Object.keys(C.statsParse(JSON.stringify({ v: 1, m: { '2026-13': { s: 1 }, 'abc': { s: 1 }, '2026-11': { s: -1 }, '2026-10': { s: 1, o: 2 } } })).m).length === 0);
    t('月・種類が違えば書かない', C.statsAdd(null, '2026/12', 's') === null && C.statsAdd(null, '2026-12', 'name') === null);
    t('元を開いた数が要約の数を超える足し方はしない', C.statsAdd(null, '2026-12', 'o') === null && C.statsAdd(null, '2026-12', 'md') === null);
    let r = null;
    for (let y = 2024; y <= 2026; y++) for (let mo = 1; mo <= 12; mo++) r = C.statsAdd(r, y + '-' + ('0' + mo).slice(-2), 's');
    const ks = Object.keys(C.statsParse(r).m).sort();
    t('残すのは24か月まで（古い月から捨てる）', ks.length === 24 && ks[0] === '2025-01' && ks[23] === '2026-12', ks.length);
    let q = null; ['s', 's', 's', 's', 'o', 'o', 'o', 'ms', 'md'].forEach(f => { q = C.statsAdd(q, '2026-12', f); });
    q = C.statsAdd(q, '2026-11', 's');
    const rows = C.statsRows(q);
    t('新しい月から並べる', rows[0].month === '2026-12' && rows[1].month === '2026-11');
    t('割合を出す', rows[0].pct === 75 && rows[0].text === '2026年12月: 要約 4回・元を開いた 3回（75%）・「元を必ず読む」の印 1回のうち既読 1回', rows[0].text);
    t('開いていない月は 0%', rows[1].pct === 0 && /元を開いた 0回（0%）/.test(rows[1].text));
    t('monthOf は年-月', C.monthOf(new Date(2026, 0, 5)) === '2026-01' && C.monthOf('x') === '');
  }

  console.log('3. 要約の上の「元を必ず読む」と既読');
  {
    const W = world();
    const nodes = nodesFor(ROWS);
    const host = mount(W, mkCtx(ROWS, 's1', nodes));
    t('要約を出す前は印も数も無い', cls(host, 'hsum-must').length === 0 && !W.store.hosum_open_stats);
    await summarize(W, host, ANSWER);
    const band = cls(host, 'hsum-must')[0];
    t('印を出す（区分の名前つき）', !!band && /⚠ 元を必ず読む（転倒・受診・薬の変更）/.test(band.textContent));
    t('AI が要約から落とした転倒の記録にもボタンがある', cls(host, 'hsum-must-go').length === 2 && /12\/2 03:10 転倒/.test(cls(host, 'hsum-must-go')[0].textContent));
    const sec = host.children[0];
    const bd = sec.children[1];
    t('印は要約の文の上', bd.children.indexOf(band) >= 0 && bd.children.indexOf(band) < bd.children.indexOf(cls(host, 'hsum-list')[0]));
    t('開くまでは「未読」（あと2件）', /^未読:/.test(cls(host, 'hsum-must-st')[0].textContent) && /あと 2 件/.test(cls(host, 'hsum-must-st')[0].textContent));
    t('要約を出した回数と印のあった回数を数える', JSON.stringify(counts(W, NOW)) === '{"s":1,"o":0,"ms":1,"md":0}', counts(W, NOW));

    cls(host, 'hsum-ref')[0].click(); await tick();   // 印の無い記録（朝食）を開く
    t('元を開いた回数を数える', counts(W, NOW).o === 1);
    t('印の無い記録を開いても未読のまま', /^未読:/.test(cls(host, 'hsum-must-st')[0].textContent));
    cls(host, 'hsum-ref')[1].click(); await tick();   // 要約の文のボタンから処方変更の記録を開く
    t('同じ要約で何度開いても元を開いた回数は1回', counts(W, NOW).o === 1);
    t('文のボタンから開いた印の記録も開いた扱い（あと1件）', /あと 1 件/.test(cls(host, 'hsum-must-st')[0].textContent) && /✓ 開いた 12\/3/.test(cls(host, 'hsum-must-go')[1].textContent));
    t('全部開くまでは既読の数を足さない', counts(W, NOW).md === 0);
    cls(host, 'hsum-must-go')[0].click(); await tick();   // 転倒の記録を開く
    t('元の記録へ移る', nodes.get(ROWS[1]).scrolled >= 1 && nodes.get(ROWS[1]).classList.contains('hsum-hit'));
    t('全部開いたら「既読」', /^既読:/.test(cls(host, 'hsum-must-st')[0].textContent));
    t('既読の回数を1回数える', JSON.stringify(counts(W, NOW)) === '{"s":1,"o":1,"ms":1,"md":1}', counts(W, NOW));
    cls(host, 'hsum-must-go')[0].click(); await tick();
    t('既読の後にもう一度開いても数を足さない', JSON.stringify(counts(W, NOW)) === '{"s":1,"o":1,"ms":1,"md":1}');

    await summarize(W, host, ANSWER);   // 作り直す
    t('作り直した要約は新しい1回（未読に戻る）', counts(W, NOW).s === 2 && counts(W, NOW).ms === 2 && /^未読:/.test(cls(host, 'hsum-must-st')[0].textContent));

    const kept = W.store.hosum_open_stats;
    t('端末に残すのは年-月と数だけ', /^\{"v":1,"m":\{("\d{4}-\d{2}":\{"s":\d+,"o":\d+,"ms":\d+,"md":\d+\},?)*\}\}$/.test(kept)
      && ['甲野', '一郎', '転倒', '朝食', '処方', '12-02', '03:10'].every(w => kept.indexOf(w) < 0), kept);
    t('ほかの鍵・sessionStorage に書かない', W.writes.every(k => k === 'hosum_open_stats'), W.writes);
    t('console に出さない', W.logs.length === 0);
  }
  {
    /* 要約の数が多い月（s=5）でも、同じ要約で何度開いても元を開いた回数は1回だけ（上限の守りに頼らずに確かめる） */
    const W = world({ store: { hosum_open_stats: JSON.stringify({ v: 1, m: { [NOW]: { s: 5, o: 0, ms: 0, md: 0 } } }) } });
    const host = mount(W, mkCtx(PLAIN_ROWS, 's1', nodesFor(PLAIN_ROWS)));
    await summarize(W, host, PLAIN_ANSWER);
    for (let i = 0; i < 3; i++) { cls(host, 'hsum-ref')[0].click(); await tick(); }
    t('同じ要約で3回開いても元を開いた回数は1回（要約の数が多い月で）', JSON.stringify(counts(W, NOW)) === '{"s":6,"o":1,"ms":0,"md":0}', counts(W, NOW));
  }
  {
    const W = world();
    const host = mount(W, mkCtx(PLAIN_ROWS, 's1', nodesFor(PLAIN_ROWS)));
    await summarize(W, host, PLAIN_ANSWER);
    t('語の無い記録だけなら印を出さない・印の数を足さない', cls(host, 'hsum-must').length === 0 && JSON.stringify(counts(W, NOW)) === '{"s":1,"o":0,"ms":0,"md":0}');
  }
  {
    const W = world();
    const host = mount(W, mkCtx(ROWS, 's1', null));
    await summarize(W, host, ANSWER);
    cls(host, 'hsum-must-go')[0].click(); await tick();
    t('元の記録へ移れない時は開いた扱いにしない', counts(W, NOW).o === 0 && /あと 2 件/.test(cls(host, 'hsum-must-st')[0].textContent));
  }
  {
    const W = world();
    const host = mount(W, mkCtx(ROWS, 's1', nodesFor(ROWS)));
    cls(host, 'hsum-go')[0].click(); await tick();
    mount(W, mkCtx(ROWS, 's2', nodesFor(ROWS)));   // 期間を読み直した
    W.pending[0](reply(ANSWER)); await tick();
    t('捨てた答えは数えない', !W.store.hosum_open_stats);
  }
  {
    const W = world({ store: { hosum_open_stats: '{壊れた控え' } });
    const host = mount(W, mkCtx(ROWS, 's1', nodesFor(ROWS)));
    await summarize(W, host, ANSWER);
    t('崩れた控えがあっても止まらず作り直す', counts(W, NOW) && counts(W, NOW).s === 1 && W.logs.length === 0);
  }

  console.log('4. 管理者にだけ出す・現場の端末');
  {
    const W = world({ role: 'admin', store: { hosum_open_stats: JSON.stringify({ v: 1, m: { '2026-11': { s: 4, o: 3, ms: 2, md: 1 } } }) } });
    const host = mount(W, mkCtx(ROWS, 's1', nodesFor(ROWS)));
    await tick();
    const st = cls(host, 'hsum-stats')[0];
    t('管理者には要約を作る前から月ごとの数を出す', !!st && /2026年11月: 要約 4回・元を開いた 3回（75%）・「元を必ず読む」の印 2回のうち既読 1回/.test(st.textContent));
    t('この端末の分だと書く', /この端末の分/.test(st.textContent) && /どこへも送っていません/.test(st.textContent));
    await summarize(W, host, ANSWER);
    t('要約を出した後は今月の数も出す', new RegExp(NOW.slice(0, 4) + '年' + Number(NOW.slice(5)) + '月: 要約 1回').test(cls(host, 'hsum-stats')[0].textContent));
  }
  {
    const W = world({ role: 'office', store: { hosum_open_stats: JSON.stringify({ v: 1, m: { '2026-11': { s: 4, o: 3, ms: 0, md: 0 } } }) } });
    const host = mount(W, mkCtx(ROWS, 's1', nodesFor(ROWS)));
    await tick();
    await summarize(W, host, ANSWER);
    t('事務所には数を出さない', cls(host, 'hsum-stats').length === 0 && !/要約 4回/.test(host.textContent));
    t('事務所にも「元を必ず読む」は出す', cls(host, 'hsum-must').length === 1);
  }
  {
    /* 箱を出すたびに役割を確かめ直す: 管理者→事務所に替わったら消え、2段階認証の前（ok でない）は出さず、済んだら出す */
    let role = 'admin', status = 'ok';
    const W = world({ store: { hosum_open_stats: JSON.stringify({ v: 1, m: { '2026-11': { s: 1, o: 1, ms: 0, md: 0 } } }) } });
    W.box.SUAuth.check = () => Promise.resolve({ status, role });
    let host = mount(W, mkCtx(ROWS, 's1', nodesFor(ROWS))); await tick();
    t('管理者の時は出す', cls(host, 'hsum-stats').length === 1);
    role = 'office';
    host = mount(W, mkCtx(ROWS, 's2', nodesFor(ROWS))); await tick();
    t('別のタブで事務所に替わった後、次に箱を出した時には消える', cls(host, 'hsum-stats').length === 0);
    role = 'admin'; status = 'mfa_verify';
    host = mount(W, mkCtx(ROWS, 's3', nodesFor(ROWS))); await tick();
    t('2段階認証の前は出さない', cls(host, 'hsum-stats').length === 0);
    status = 'ok';
    host = mount(W, mkCtx(ROWS, 's4', nodesFor(ROWS))); await tick();
    t('2段階認証を済ませた後、次に箱を出した時には出す', cls(host, 'hsum-stats').length === 1);
    W.box.SUAuth.check = () => Promise.reject(new Error('x'));
    host = mount(W, mkCtx(ROWS, 's5', nodesFor(ROWS))); await tick();
    t('確かめられない時は出さない', cls(host, 'hsum-stats').length === 0);
    W.box.SUAuth.check = () => Promise.resolve({ status: 'ok', role: 'admin' });
    host = mount(W, mkCtx(ROWS, 's6', nodesFor(ROWS))); await tick();
    t('確かめに失敗した後も、次に箱を出した時に確かめ直す', cls(host, 'hsum-stats').length === 1);
  }
  {
    const W = world({ field: true });
    t('現場の端末では箱を出さない・数えない', W.HoSum.panel(mkCtx(ROWS, 's1')) === null && W.writes.length === 0);
  }

  console.log('5. 画面（moushiokuri-viewer.html）');
  {
    const html = fs.readFileSync(path.join(ROOT, 'moushiokuri-viewer.html'), 'utf8');
    const v1 = (html.match(/<script src="ho-sum-calc\.js\?v=([\d.-]+)"><\/script>/) || [])[1];
    const v2 = (html.match(/<script src="ho-sum\.js\?v=([\d.-]+)"><\/script>/) || [])[1];
    t('2つの部品を同じ版で読む（preload も同じ）', v1 && v1 === v2 && html.indexOf('href="ho-sum-calc.js?v=' + v1 + '"') >= 0 && html.indexOf('href="ho-sum.js?v=' + v2 + '"') >= 0, [v1, v2]);
    const go = (html.match(/\.hsum \.hsum-must-go \{[^}]*\}/) || [''])[0];
    const sm = (html.match(/\.hsum-stats > summary \{[^}]*\}/) || [''])[0];
    t('印のボタンと管理者の開閉は 44px 以上', /min-height:44px/.test(go) && /min-height:44px/.test(sm), [go, sm]);
    const src = fs.readFileSync(path.join(ROOT, 'ho-sum.js'), 'utf8');
    t('部品は innerHTML を使わない', src.indexOf('innerHTML') < 0);
  }

  console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
