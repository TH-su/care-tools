/* 申送ビューアの AI要約（1人ずつ）の箱と通信（ho-sum.js）と、画面への入れ方の試験（2026-12-07 本人指示）
   実行: node check/unit/ho_sum_page_test.js
   守りたいこと:
     1. 現場の端末では箱を出さない。事務所・管理者としてログインしていなければ送らない
     2. 押した時だけ1回送る。送るのは用途 ho_summary と、選んでいる1人の行だけで作った材料
     3. 確かめに通った答えだけを出し、文ごとの日時のボタンで元の記録へ移る。通らない答えは要約を出さず断りの文だけ
     4. 別の方・別の期間へ移った後に届いた答えは捨てる
     5. 要約も送った文も端末（localStorage・sessionStorage）に残さない。console に出さない
     6. 画面（moushiokuri-viewer.html）は、選んだ方の行（eventsFor(SEL)）だけを渡し、ほかの方は氏名とヨミだけを渡す。前の AI 要約（ledger）は止めたまま
   ★氏名・記録はすべて架空。DOM は小さな偽物で動かす。 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* ── 小さな偽の DOM ── */
function el(tag) {
  const o = {
    tag, children: [], attrs: {}, className: '', parentNode: null, listeners: {}, disabled: false, _text: '',
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    appendChild(c) { c.parentNode = o; o.children.push(c); return c; },
    replaceChild(n, old) { const i = o.children.indexOf(old); if (i >= 0) { o.children[i] = n; n.parentNode = o; old.parentNode = null; } return old; },
    setAttribute(k, v) { o.attrs[k] = String(v); }, hasAttribute(k) { return k in o.attrs; },
    addEventListener(k, f) { (o.listeners[k] = o.listeners[k] || []).push(f); },
    click() { (o.listeners.click || []).forEach(f => f()); },
    scrollIntoView() { o.scrolled = (o.scrolled || 0) + 1; }, focus() { o.focused = true; }, offsetWidth: 1
  };
  Object.defineProperty(o, 'textContent', { get() { return o._text + o.children.map(c => c.textContent).join(''); }, set(v) { o._text = String(v); o.children = []; } });
  return o;
}
function textNode(s) { return { textContent: String(s), children: [] }; }
function all(node, pred, out = []) { if (!node || !node.children) return out; if (pred(node)) out.push(node); node.children.forEach(c => all(c, pred, out)); return out; }
const tick = () => new Promise(r => setImmediate(r));

function world(opt) {
  opt = opt || {};
  const store = {}, writes = [];
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { writes.push(k); store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  if (opt.field) store.su_device_role = 'field';
  const calls = [], pending = [];
  const SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: 'ok', role: opt.role || 'office' }),
    client: () => ({ functions: { invoke: (name, args) => { calls.push({ name, args }); return new Promise(res => pending.push(res)); } } })
  };
  const logs = [];
  const box = {
    window: null, document: { createElement: el, createTextNode: textNode, scripts: [], head: el('head') },
    localStorage: ls, sessionStorage: { getItem: () => null, setItem: (k) => writes.push('ss:' + k) },
    SUAuth, console: { log: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) },
    setTimeout, clearTimeout, Promise, JSON, Object, String, Number, Math, Array, Date, Error, WeakMap
  };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ho-sum-calc.js'), 'utf8'), box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ho-sum.js'), 'utf8'), box);
  return { box, calls, pending, writes, logs, HoSum: box.HoSum };
}

const ROWS_A = [
  { kind: 'resident', name: '甲野 一郎', date: '2026-12-01', time: '14:05', shift: 'day', body: 'KT37.8℃。カロナール200mg 1錠服用。', reporter: '記入者丁' },
  { kind: 'resident', name: '甲野 一郎', date: '2026-12-02', time: '09:00', shift: 'day', body: '朝食8割摂取。乙山さんと談笑。' }
];
const ROWS_B = [{ kind: 'resident', name: '乙山 花子', date: '2026-12-01', time: '10:00', shift: 'day', body: '目印ゼータ 嘔吐あり' }];
const OTHERS_A = [{ name: '乙山 花子', kana: 'おつやま はなこ' }];
function ctxA(stamp, nodes) {
  return { key: '甲野一郎', name: '甲野 一郎', kana: 'こうの いちろう', dup: 1, rows: ROWS_A, others: OTHERS_A, stamp: stamp || 's1',
           nodeOf: r => (nodes ? nodes.get(r) : null) };
}
function ctxB() { return { key: '乙山花子', name: '乙山 花子', kana: '', dup: 1, rows: ROWS_B, others: [{ name: '甲野 一郎', kana: '' }], stamp: 's1', nodeOf: () => null }; }
function mount(W, ctx) { const host = el('div'); const p = W.HoSum.panel(ctx); if (p) host.appendChild(p); return host; }
const GOOD = { ok: true, status: 200, data: { content: [{ type: 'text', text: JSON.stringify({ items: [
  { text: '12/1 14:05にKT37.8℃、カロナール200mgを1錠服用。', refs: [1] }, { text: '朝食8割摂取。', refs: [2] }] }) }] } };
const BAD = { ok: true, status: 200, data: { content: [{ type: 'text', text: JSON.stringify({ items: [
  { text: '朝食8割摂取。', refs: [2] }, { text: 'KT39.2℃の発熱。', refs: [1] }] }) }] } };
const goBtn = host => all(host, n => n.className === 'hsum-go')[0];

(async () => {
  console.log('1. 出す端末・送れる人');
  {
    const W = world({ field: true });
    t('現場の端末では箱を出さない', W.HoSum.panel(ctxA()) === null);
  }
  {
    const W = world({ role: 'field' });
    const host = mount(W, ctxA());
    goBtn(host).click(); await tick(); await tick();
    t('現場のアカウントでは送らない', W.calls.length === 0);
    t('ログインの断りを出す', /事務所・管理者としてログイン/.test(host.textContent));
  }

  console.log('2. 押した時だけ1人分を送る・確かめに通った答えだけ出す');
  {
    const W = world();
    const nodes = new WeakMap(); const evEl = el('div'); evEl.className = 'ev'; nodes.set(ROWS_A[0], evEl);
    const host = mount(W, ctxA('s1', nodes));
    t('箱を出しただけでは送らない', W.calls.length === 0);
    goBtn(host).click(); await tick(); await tick();
    t('1回だけ送る', W.calls.length === 1);
    const c = W.calls[0];
    t('送り先は su-ai・用途は ho_summary', c.name === 'su-ai' && c.args.body.purpose === 'ho_summary');
    const sent = JSON.stringify(c.args.body.body);
    t('送る文にほかの方の記録が無い', sent.indexOf('ゼータ') < 0 && sent.indexOf('嘔吐') < 0);
    t('送る文に氏名・記入者が無い', ['甲野', '一郎', '乙山', '花子', '記入者丁'].every(w => sent.indexOf(w) < 0));
    t('送っている間はボタンを押せない', goBtn(host).disabled === true);
    W.pending[0](({ data: GOOD })); await tick(); await tick();
    const refs = all(host, n => n.className === 'hsum-ref');
    t('答えの文を出す', /KT37\.8℃/.test(host.textContent) && /朝食8割摂取/.test(host.textContent));
    t('文ごとに元の記録の日時のボタン', refs.length === 2 && refs[0].textContent === '12/1 14:05' && refs[1].textContent === '12/2 09:00');
    refs[0].click();
    t('日時のボタンで元の記録へ移り、印を付ける', evEl.scrolled === 1 && evEl.classList.contains('hsum-hit'));
    t('印刷に出さない（noprint）', /noprint/.test(host.children[0].className));
  }
  {
    const W = world();
    const host = mount(W, ctxA());
    goBtn(host).click(); await tick(); await tick();
    W.pending[0]({ data: BAD }); await tick(); await tick();
    t('元に無い数値が1つでもあれば要約を出さない', !/朝食8割/.test(host.textContent) && /元の記録に無い数値/.test(host.textContent));
    t('日時のボタンも出さない', all(host, n => n.className === 'hsum-ref').length === 0);
  }
  {
    const W = world();
    const host = mount(W, ctxA());
    goBtn(host).click(); await tick(); await tick();
    W.pending[0]({ data: { ok: false, error: 'ai_bad_request' } }); await tick(); await tick();
    t('古い受け口（用途を知らない）は「まだ使えません」', /まだ AI要約を使えません/.test(host.textContent));
  }

  {
    const W = world();
    const host = mount(W, Object.assign(ctxA(), { dup: 2 }));
    goBtn(host).click(); await tick(); await tick();
    t('名簿に同じお名前の方が2人以上なら送らない', W.calls.length === 0 && /同じお名前の方が2人以上/.test(host.textContent));
  }

  console.log('3. 別の方・別の期間へ移った後の答えは捨てる');
  {
    const W = world();
    const host = mount(W, ctxA());
    goBtn(host).click(); await tick(); await tick();
    const hostB = mount(W, ctxB());                    // 答えを待つ間に別の方を開いた
    W.pending[0]({ data: GOOD }); await tick(); await tick();
    t('別の方の箱に前の方の要約が出ない', !/KT37/.test(hostB.textContent) && W.HoSum._state() === null);
    const hostA2 = mount(W, ctxA());                  // 元の方へ戻っても、捨てた答えは出ない
    t('元の方へ戻っても捨てた答えは出ない', !/KT37/.test(hostA2.textContent));
  }
  {
    const W = world();
    const host = mount(W, ctxA('s1'));
    goBtn(host).click(); await tick(); await tick();
    mount(W, ctxA('s2'));                              // 期間を読み直した
    W.pending[0]({ data: GOOD }); await tick(); await tick();
    t('期間を読み直した後の答えは捨てる', W.HoSum._state() === null);
  }

  console.log('4. 端末に残さない・console に出さない');
  {
    const W = world();
    const host = mount(W, ctxA());
    goBtn(host).click(); await tick(); await tick();
    W.pending[0]({ data: GOOD }); await tick(); await tick();
    /* 2026-12-18 本人指示で、要約を出した回数などの数だけを月ごとに端末へ残すようにした（鍵 hosum_open_stats）。
       それ以外の鍵・sessionStorage には書かないこと、残した中身が年-月と数だけであることを確かめる */
    t('localStorage に書くのは月ごとの数の鍵だけ・sessionStorage に書かない', W.writes.every(k => k === 'hosum_open_stats'), W.writes);
    const kept = W.box.localStorage.getItem('hosum_open_stats') || '';
    t('残した中身は年-月と数だけ（氏名・記録・要約の文が無い）', /^\{"v":1,"m":\{("\d{4}-\d{2}":\{"s":\d+,"o":\d+,"ms":\d+,"md":\d+\},?)*\}\}$/.test(kept) && ['甲野', 'KT37', '朝食', '記入者丁'].every(w => kept.indexOf(w) < 0), kept);
    t('console に出さない', W.logs.length === 0);
  }

  console.log('5. 画面への入れ方（moushiokuri-viewer.html）');
  {
    const src = fs.readFileSync(path.join(ROOT, 'moushiokuri-viewer.html'), 'utf8');
    const s = src.indexOf('function renderTimeline(');
    const body = src.slice(s, src.indexOf('\nfunction ', s + 10));
    t('部品を読み込む', /<script src="ho-sum-calc\.js\?v=[\d-.]+"><\/script>/.test(src) && /<script src="ho-sum\.js\?v=[\d-.]+"><\/script>/.test(src));
    t('渡す行は選んだ方の行（eventsFor(SEL)）だけ', /var rows = eventsFor\(SEL\);/.test(body) && /HoSum\.panel\(\{ key:SEL, name:name, kana: m \? m\.kana : '', alias:alias, dup:dup, rows:rows, others:others/.test(body));
    t('ほかの方は氏名とヨミだけを渡す（申し送りと名簿の両方の表記）', /others\.push\(\{ name:nm, kana:kn \|\| '' \}\)/.test(body) && /addOther\(e\.name, rr \? rr\.kana : ''\)/.test(body) && /addOther\(r\.name, r\.kana\)/.test(body) && !/others\.push\(e\)/.test(body));
    t('名簿で同じお名前の方を数えて渡す', /if\(r\.norm === SEL\) dup\+\+;/.test(body));
    t('前の AI 要約（ledger）は止めたまま', /var SHOW_AI_SUMMARY = false;/.test(src));
    t('.gitignore で公開する', ['ho-sum-calc.js', 'ho-sum.js'].every(f => fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n').indexOf('!/' + f) >= 0));
  }

  console.log('6. 記入者の名前を伏せて送る（画面の集め方から送る文まで）');
  {
    const src = fs.readFileSync(path.join(ROOT, 'moushiokuri-viewer.html'), 'utf8');
    const m = /var staff = \[\], seenSt = \{\};\n\s*(DATA\.events\.forEach\(function\(e\)\{ var w = e\.reporter[^\n]*)/.exec(src);
    t('画面に記入者を集める行がある', !!m);
    const DATA = { events: [{ reporter: '戊田花子' }, { reporter: '丙丁' }, { reporter: '戊田花子' }, { reporter: '' }, {}] };
    const staff = [], seenSt = {};
    if (m) new Function('DATA', 'staff', 'seenSt', m[1])(DATA, staff, seenSt);
    t('記入者の文字列を重ねずに集める', JSON.stringify(staff) === JSON.stringify(['戊田花子', '丙丁']), staff);
    const W = world();
    const rows = [{ kind: 'resident', name: '甲野 一郎', date: '2026-12-03', time: '10:00', shift: 'day', body: '戊田より処置。甲乙・丙丁で対応。花子さんへ報告。', reporter: '戊田花子' }];
    const host = mount(W, Object.assign(ctxA(), { rows, staff }));
    goBtn(host).click(); await tick(); await tick();
    const sent = W.calls[0] ? JSON.stringify(W.calls[0].args.body.body) : '';
    t('送る文に記入者の名前（姓・名・空白なしの姓名）が無い', W.calls.length === 1 && ['戊田', '花子', '丙丁'].every(w => sent.indexOf(w) < 0), sent);
  }

  console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✗ 例外: ' + (e && e.stack)); process.exit(1); });
