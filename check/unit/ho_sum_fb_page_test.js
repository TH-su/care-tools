/* 申送ビューアの AI要約への返事の欄（ho-sum.js・2026-12-12 本人指示）の試験
   実行: node check/unit/ho_sum_fb_page_test.js
   守りたいこと:
     1. 出した要約の下に「役に立った」「違う所がある」。違う所がある時は文ごとに種類（日時・数値・薬名・人名・その他）を選ぶ
     2. 共通 DB へ送るのは返事と種類ごとの文の数だけ（文・番号・氏名・日付は送らない）。1つの要約に1回だけ
     3. 照合を厳しくする種類は、共通 DB の種類とこの画面で違うと返した種類を合わせる。共通 DB を読めない時は全部の種類を厳しく
     4. 違うと返した後は、出ている要約を厳しくしてもう一度確かめ、通らなければ下げる。同じ方の次の要約も厳しく確かめる
     5. 送れなかった時は「受け取りました」と出さない。管理者には回数の1行を出す（事務所には出さない）
     6. 端末（localStorage・sessionStorage）に残さない。console に出さない。画面の押す所は 44px 以上
   ★氏名・記録はすべて架空。DOM は小さな偽物で動かす。 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

function el(tag) {
  const o = {
    tag, children: [], attrs: {}, className: '', parentNode: null, listeners: {}, disabled: false, _text: '', value: '', selected: false,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    appendChild(c) { c.parentNode = o; o.children.push(c); return c; },
    replaceChild(n, old) { const i = o.children.indexOf(old); if (i >= 0) { o.children[i] = n; n.parentNode = o; old.parentNode = null; } return old; },
    setAttribute(k, v) { o.attrs[k] = String(v); }, hasAttribute(k) { return k in o.attrs; },
    addEventListener(k, f) { (o.listeners[k] = o.listeners[k] || []).push(f); },
    click() { (o.listeners.click || []).forEach(f => f()); },
    change(v) { o.value = v; (o.listeners.change || []).forEach(f => f()); },
    scrollIntoView() { }, focus() { }, offsetWidth: 1
  };
  Object.defineProperty(o, 'textContent', { get() { return o._text + o.children.map(c => c.textContent).join(''); }, set(v) { o._text = String(v); o.children = []; } });
  return o;
}
function textNode(s) { return { textContent: String(s), children: [] }; }
function all(node, pred, out = []) { if (!node || !node.children) return out; if (pred(node)) out.push(node); node.children.forEach(c => all(c, pred, out)); return out; }
const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };

/* opt.get: ho_sum_fb_get の答え（関数）・opt.put: ho_sum_fb_put の答え（関数）・opt.role */
function world(opt) {
  opt = opt || {};
  const writes = [], rpcs = [], pending = [], logs = [], invokes = [];
  const ls = { getItem: () => null, setItem: k => writes.push(k), removeItem: () => { } };
  const SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: 'ok', role: opt.role || 'office' }),
    client: () => ({
      functions: { invoke: (name, args) => { invokes.push(args); return new Promise(res => pending.push(res)); } },
      rpc: (name, args) => {
        rpcs.push({ name, args: JSON.parse(JSON.stringify(args)) });
        const f = name === 'ho_sum_fb_get' ? (opt.get || (() => ({ data: { ok: true, strict: [], strict_days: 30 } })))
                                           : (opt.put || (() => ({ data: { ok: true } })));
        try { return Promise.resolve(f(args)); } catch (e) { return Promise.reject(e); }
      }
    })
  };
  const box = {
    window: null, document: { createElement: el, createTextNode: textNode, scripts: [], head: el('head') },
    localStorage: ls, sessionStorage: { getItem: () => null, setItem: k => writes.push('ss:' + k) },
    SUAuth, console: { log: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) },
    setTimeout: opt.fast ? (f, ms) => setTimeout(f, ms > 1000 ? 30 : ms) : setTimeout, clearTimeout, Promise, JSON, Object, String, Number, Math, Array, Date, Error, WeakMap
  };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ho-sum-calc.js'), 'utf8'), box);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'ho-sum.js'), 'utf8'), box);
  return { box, rpcs, pending, writes, logs, invokes, HoSum: box.HoSum };
}

const ROWS = [
  { kind: 'resident', name: '甲野 一郎', date: '2026-12-01', time: '14:05', shift: 'day', body: 'KT37.8℃。SpO2 96 で安定。', reporter: '記入者丁' },
  { kind: 'resident', name: '甲野 一郎', date: '2026-12-02', time: '09:00', shift: 'day', body: '朝食8割摂取。' }
];
const ctx = (stamp) => ({ key: '甲野一郎', name: '甲野 一郎', kana: 'こうの いちろう', dup: 1, rows: ROWS, others: [], stamp: stamp || 's1', nodeOf: () => null });
const reply = items => ({ data: { ok: true, status: 200, data: { content: [{ type: 'text', text: JSON.stringify({ items }) }] } } });
const PLAIN = [{ text: 'KT37.8℃で安定。', refs: [1] }, { text: '朝食8割摂取。', refs: [2] }];
const PCT = [{ text: 'KT37.8℃、SpO2 96% で安定。', refs: [1] }, { text: '朝食8割摂取。', refs: [2] }];   // 96 → 96% は数値を厳しくすると止まる
const SECRET = ['KT37', '朝食', '甲野', '一郎', '記入者丁', '2026-12', '12/1'];

function mount(W, c) { const host = el('div'); host.appendChild(W.HoSum.panel(c)); return host; }
const byCls = (h, c) => all(h, n => n.className === c);
const btn = (h, label) => all(h, n => n.className === 'hsum-fb-btn' && n.textContent === label)[0];
async function summarize(W, host, items) {
  byCls(host, 'hsum-go')[0].click(); await tick();
  W.pending.shift()(reply(items)); await tick();
}

(async () => {
  console.log('1. 返事の欄');
  {
    const W = world();
    const host = mount(W, ctx());
    t('要約を作る前は返事の欄を出さない', !btn(host, '役に立った'));
    await summarize(W, host, PLAIN);
    t('要約の下に「役に立った」「違う所がある」', !!btn(host, '役に立った') && !!btn(host, '違う所がある'));
    t('厳しくする種類が無い時は、厳しくしている旨を出さない', byCls(host, 'muted hsum-note hsum-strict').length === 0);
    btn(host, '違う所がある').click(); await tick();
    const sels = byCls(host, 'hsum-pick');
    t('違う所がある: 文ごとに種類を選ぶ欄（文の数と同じ）', sels.length === 2);
    t('種類は 合っている・日時・数値・薬名・人名・その他', sels[0].children.map(o => o.textContent).join() === '合っている,日時が違う,数値が違う,薬名が違う,人名が違う,その他が違う');
    t('選ぶ欄に読み上げ用の名前', /1番目の文の違う所/.test(sels[0].attrs['aria-label'] || ''));
    btn(host, '送る').click(); await tick();
    t('1つも選ばずに送ると、送らずに選ぶよう出す', W.rpcs.filter(r => r.name === 'ho_sum_fb_put').length === 0 && /1つ以上選び/.test(host.textContent));
    btn(host, 'やめる').click(); await tick();
    t('やめると元の2つのボタンに戻る', !!btn(host, '役に立った') && byCls(host, 'hsum-pick').length === 0);
  }

  console.log('2. 役に立った: 送るのは返事だけ・1回だけ');
  {
    const W = world();
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    btn(host, '役に立った').click(); await tick();
    const puts = W.rpcs.filter(r => r.name === 'ho_sum_fb_put');
    t('ho_sum_fb_put を1回呼ぶ', puts.length === 1);
    t('送るのは p_verdict good と空の種類だけ', JSON.stringify(puts[0].args) === JSON.stringify({ p_verdict: 'good', p_kinds: {} }));
    t('受け取りました、を出し、ボタンは消える（2回目は送れない）', /返事を受け取りました/.test(host.textContent) && !btn(host, '役に立った'));
    t('要約は出したまま', /朝食8割摂取/.test(host.textContent));
  }

  console.log('3. 違う所がある: 種類ごとの数だけ送る・照合を厳しくする');
  {
    const W = world();
    const host = mount(W, ctx());
    await summarize(W, host, PCT);
    t('数値を厳しくしていない時は 96% の文も出る', /SpO2 96%/.test(host.textContent));
    btn(host, '違う所がある').click(); await tick();
    byCls(host, 'hsum-pick')[0].change('num'); await tick();
    btn(host, '送る').click(); await tick();
    const put = W.rpcs.filter(r => r.name === 'ho_sum_fb_put')[0];
    t('送るのは p_verdict wrong と種類ごとの数だけ', put && JSON.stringify(put.args) === JSON.stringify({ p_verdict: 'wrong', p_kinds: { num: 1 } }), put);
    const sent = JSON.stringify(W.rpcs);
    t('返事に文・氏名・記入者・日付が入らない', SECRET.every(w => sent.indexOf(w) < 0));
    t('数値を厳しくしてもう一度確かめ、通らない要約は下げる', !/SpO2 96%/.test(host.textContent) && /要約を下げました/.test(host.textContent));
    t('この画面で数値を厳しくする印（メモリだけ）', W.HoSum._local()['甲野一郎'] && W.HoSum._local()['甲野一郎'].num === true);
    // 同じ方の次の要約も厳しく
    byCls(host, 'hsum-go')[0].click(); await tick();
    W.pending.shift()(reply(PCT)); await tick();
    t('同じ方の次の要約も数値を厳しく確かめ、出さない（厳しくしている旨つき）', !/SpO2 96%/.test(host.textContent) && /照合を厳しくしています/.test(host.textContent));
    W.pending.length = 0;
    byCls(host, 'hsum-go')[0].click(); await tick();
    W.pending.shift()(reply(PLAIN)); await tick();
    t('元の記録どおりの要約は出し、厳しくしている種類（数値）を書く', /朝食8割摂取/.test(host.textContent) && /前に「違う所がある」と返された種類（数値）/.test(host.textContent));
  }
  {
    const W = world();
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    btn(host, '違う所がある').click(); await tick();
    byCls(host, 'hsum-pick')[1].change('other'); await tick();
    byCls(host, 'hsum-pick')[0].change('date'); await tick();
    btn(host, '送る').click(); await tick();
    const put = W.rpcs.filter(r => r.name === 'ho_sum_fb_put')[0];
    t('2つの文を選ぶと2種類の数', put && JSON.stringify(put.args.p_kinds) === JSON.stringify({ date: 1, other: 1 }), put && put.args);
    t('厳しくしても通る要約は出したまま・次から厳しくする旨', /朝食8割摂取/.test(host.textContent) && /次から照合を厳しくします/.test(host.textContent));
  }

  console.log('4. 共通 DB の種類・読めない時・送れない時');
  {
    const W = world({ get: () => ({ data: { ok: true, strict: ['num'], strict_days: 30 } }) });
    const host = mount(W, ctx());
    await summarize(W, host, PCT);
    t('共通 DB で数値が厳しい時は 96% の文を出さない', !/SpO2 96%/.test(host.textContent) && /照合を厳しくしています/.test(host.textContent));
  }
  {
    const W = world({ get: () => { throw new Error('no function'); } });
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    t('共通 DB を読めない時は全部の種類を厳しくし、その旨を出す', /全部の種類（日時・数値・薬名・人名・その他）で照合を厳しく/.test(host.textContent));
  }
  {
    const W = world({ get: () => ({ data: { ok: false, error: 'x' } }) });
    const host = mount(W, ctx());
    await summarize(W, host, PCT);
    t('共通 DB の答えの形が違う時も全部の種類を厳しく（96% は出さない）', !/SpO2 96%/.test(host.textContent));
  }
  {
    const W = world({ put: () => ({ error: { message: 'x' }, data: null }) });
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    btn(host, '違う所がある').click(); await tick();
    byCls(host, 'hsum-pick')[0].change('drug'); await tick();
    btn(host, '送る').click(); await tick();
    t('送れなかった時は受け取りましたと出さず、送れなかったと出す', !/返事を受け取りました/.test(host.textContent) && /返事を送れませんでした/.test(host.textContent));
    t('送れなかった時もこの画面では薬名を厳しくする', W.HoSum._local()['甲野一郎'].drug === true);
    t('選んだ種類は残り、もう一度送れる', byCls(host, 'hsum-pick')[0].value === 'drug' && !!btn(host, '送る'));
  }
  {
    const W = world({ put: () => ({ data: { ok: false, error: 'limit' } }) });
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    btn(host, '役に立った').click(); await tick();
    t('1日の上限の時はその旨を出す', /上限に達しました/.test(host.textContent) && !/返事を受け取りました/.test(host.textContent));
  }

  console.log('4b. 反証レビューの指摘の場面');
  {
    const W = world({ fast: true, get: () => new Promise(() => { }) });   // 返事の読み取りが返らない
    const host = mount(W, ctx());
    byCls(host, 'hsum-go')[0].click();
    for (let i = 0; i < 200 && !W.pending.length; i++) await new Promise(r => setTimeout(r, 2));   // 時間切れ（偽の時計で30ms）を待つ
    t('返事の読み取りが返らなくても、時間切れの後に AI へ送る（全部厳しく）', W.pending.length === 1);
    W.pending.shift()(reply(PLAIN)); await tick();
    t('要約を出し、全部の種類を厳しくした旨を出す・ボタンは押せる', /朝食8割摂取/.test(host.textContent) && /全部の種類/.test(host.textContent) && byCls(host, 'hsum-go')[0].disabled === false);
  }
  {
    const W = world({ fast: true, put: () => new Promise(() => { }) });   // 返事の送信が返らない
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    btn(host, '役に立った').click(); await tick();
    t('役に立ったを送っている間は、選ぶ欄を出さず「送っています」だけ', byCls(host, 'hsum-pick').length === 0 && /返事を送っています/.test(host.textContent));
    await new Promise(r => setTimeout(r, 80)); await tick();
    t('送信が返らない時は時間切れで送れなかったと出し、もう一度押せる', /返事を送れませんでした/.test(host.textContent) && !!btn(host, '役に立った'));
  }
  {
    const W = world({ put: () => ({ error: { message: 'x' }, data: null }) });
    const host = mount(W, ctx());
    await summarize(W, host, PCT);
    btn(host, '違う所がある').click(); await tick();
    byCls(host, 'hsum-pick')[0].change('num'); await tick();
    btn(host, '送る').click(); await tick();
    t('違う所があるを送れなかった時も、厳しくして通らない要約は下げる（送れなかった旨つき）',
      !/SpO2 96%/.test(host.textContent) && /返事を送れませんでした/.test(host.textContent) && /要約を下げました/.test(host.textContent) && !/返事を受け取りました/.test(host.textContent));
    t('要約を下げた時の文に、消えたボタンを「もう一度押してください」と求める文を出さない（反証レビュー2回目の指摘2）',
      !/もう一度押してください/.test(host.textContent) && !byCls(host, 'hsum-pick').length);
  }
  {
    const W = world();
    const host = mount(W, ctx());
    const many = []; for (let i = 0; i < 22; i++) many.push({ text: '朝食8割摂取。', refs: [2] });
    await summarize(W, host, many);
    btn(host, '違う所がある').click(); await tick();
    byCls(host, 'hsum-pick').forEach(s => s.change('other')); await tick();
    btn(host, '送る').click(); await tick();
    const put = W.rpcs.filter(r => r.name === 'ho_sum_fb_put')[0];
    t('22文を全部選んでも送れる（要約の文の上限まで）', put && put.args.p_kinds.other === 22, put && put.args);
  }
  {
    const W = world({ get: () => { throw new Error('no function'); } });
    const host = mount(W, ctx());
    await summarize(W, host, PCT);
    t('共通 DB を読めずに止めた時は「読めなかったため」と出し、「前に違うと返された」とは出さない',
      /返事の記録を読めなかったため/.test(host.textContent) && !/前に「違う所がある」と返された/.test(host.textContent));
  }
  {
    const W = world({ get: () => ({ data: { ok: true, strict: ['date'], strict_days: 30 } }) });
    const host = mount(W, ctx());
    byCls(host, 'hsum-go')[0].click(); await tick();
    const sys = W.invokes[0] && W.invokes[0].body.body.system;
    /* 指示の文面は毎月の定期タスクが直すので、文面は ho-sum-calc.js の systemFor から取る（文を二重に持たない） */
    const HC = require(path.join(ROOT, 'ho-sum-calc.js'));
    const ruleOf = k => { const o = {}; o[k] = true; const m = /\n\d+\. ([^\n]*)$/.exec(HC.systemFor({ strict: o })); return m ? m[1] : '\u0000'; };
    t('厳しくする種類（日時）は AI への指示にも足して送る（数値の決まりは足さない）', (sys || '').indexOf(ruleOf('date')) >= 0 && (sys || '').indexOf(ruleOf('num')) < 0);
    const W2 = world();
    const h2 = mount(W2, ctx());
    byCls(h2, 'hsum-go')[0].click(); await tick();
    t('厳しくする種類が無い時は今までの指示のまま', W2.invokes[0] && W2.invokes[0].body.body.system === W2.box.HoSumCalc.SYSTEM);
  }

  console.log('5. 管理者の回数の1行');
  {
    const C1 = { good: 4, wrong: 1, date: 0, num: 1, drug: 0, person: 0, other: 0 };
    const W = world({ role: 'admin', get: () => ({ data: { ok: true, strict: [], strict_days: 30, days: 30, counts: C1 } }) });
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    t('管理者には回数の1行を出す', /管理者向け: 直近30日の返事: 役に立った 4件・違う所がある 1件（違うと言われた文: 日時 0・数値 1・薬名 0・人名 0・その他 0）/.test(host.textContent));
    const W2 = world();
    const h2 = mount(W2, ctx());
    await summarize(W2, h2, PLAIN);
    t('事務所（回数が返らない）には出さない', !/管理者向け/.test(h2.textContent));
  }

  console.log('6. 端末に残さない・画面の作り');
  {
    const W = world();
    const host = mount(W, ctx());
    await summarize(W, host, PLAIN);
    btn(host, '違う所がある').click(); await tick();
    byCls(host, 'hsum-pick')[0].change('num'); await tick();
    btn(host, '送る').click(); await tick();
    /* 2026-12-18 本人指示で、要約を出した回数などの数だけを月ごとに端末へ残す（鍵 hosum_open_stats・中身は ho_sum_open_test が確かめる）。返事はそれ以外に書かない */
    t('localStorage に書くのは月ごとの数の鍵だけ・sessionStorage に書かない', W.writes.every(k => k === 'hosum_open_stats'), W.writes);
    t('console に出さない', W.logs.length === 0);
    const html = fs.readFileSync(path.join(ROOT, 'moushiokuri-viewer.html'), 'utf8');
    const css = (html.match(/\.hsum \.hsum-fb-btn \{[^}]*\}/) || [''])[0];
    t('返事のボタンは 44px 以上', /min-height:44px/.test(css), css);
    const pick = (html.match(/\.hsum \.hsum-pick \{[^}]*\}/) || [''])[0];
    t('種類を選ぶ欄は 44px 以上・文字 16px', /min-height:44px/.test(pick) && /font-size:1rem/.test(pick), pick);
    const src = fs.readFileSync(path.join(ROOT, 'ho-sum.js'), 'utf8');
    t('返事の欄も textContent だけで組む（innerHTML を使わない）', src.indexOf('innerHTML') < 0);
    /* 版の日付は毎月の定期タスク（monthly-ho-prompt）が上げるので固定しない。2つが同じ版で、日付の形であることを見る */
    const vCalc = [...html.matchAll(/ho-sum-calc\.js\?v=([^"&]+)"/g)].map(m => m[1]), vSum = [...html.matchAll(/ho-sum\.js\?v=([^"&]+)"/g)].map(m => m[1]);
    t('画面は ho-sum.js・ho-sum-calc.js を同じ版で読む', vCalc.length > 0 && vSum.length > 0 && new Set(vCalc.concat(vSum)).size === 1 && /^\d{4}-\d{2}-\d{2}(\.\d+)?$/.test(vCalc[0]), [vCalc, vSum]);
  }

  console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✗ 例外: ' + (e && e.stack)); process.exit(1); });
