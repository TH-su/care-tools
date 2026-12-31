/* 出勤・退勤の打刻（kintai-clock.js）── 打刻の直後に本人が取り消す流れと、部品の組み立ての試験（2026-12-30 新設・本人指示・統合 0277）
   実行: node check/unit/kintai_clock_undo_test.js（環境変数 KC_JS で別の版を当てられる）
   守りたいこと:
     1. いま記録できた打刻だけ、完了の画面と、その後1分の待受に「いまの打刻を取り消す」を出す（控えただけ・少し前の同じ打刻には出さない）
     2. 取り消しは本人のパスコードを入れ直して送る（●で隠す）。送るのは控えの番号・パスコード・端末の印だけ
     3. 断られた時（パスコード違い3回・時間切れ・締めた月・見つからない・止め）は、職員に分かる文で事務所へ案内する
     4. 取り消しは控えない（通信できない時に、後から自動で取り消さない）。口がまだ無い時は、以後ボタンを出さない
     5. 覚えるのはメモリだけ（端末の控えに名前・取り消しの一覧を書かない）。新しい順に3つまで・期限が来たら出さない
     6. 画面は部品の組み立てで描く（名前に部品の形の文字が入っていても、文字として出るだけ）
   やり方: kintai-clock.js 全体を偽の画面（check/unit/kc-dom.js・localStorage・SUAuth・SUAppGate）の vm で動かし、
          最後の boot() の前に中の関数を取り出す口を1つだけ足す（中身は1字も変えない）。計算の部品は本物の kintai-calc.js。
   ★番号・名前は架空（1234・架空 一郎）。出力に console.log 以外を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(process.env.KC_JS || path.join(ROOT, 'kintai-clock.js'), 'utf8');
const CALC = require(path.join(ROOT, 'kintai-calc.js'));
const { makeDoc } = require('./kc-dom.js');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 20); i++) await tick(); }

const TAIL = '\n  boot();\n})();';
if (SRC.lastIndexOf(TAIL) < 0) throw new Error('kintai-clock.js の終わりの形が見つかりません');
const HOOK = '\n  globalThis.__clk = { set: function (o) { if ("who" in o) who = o.who; if ("view" in o) view = o.view; if ("code" in o) code = o.code; }, view: function () { return view; }, punch: punch, startUndo: startUndo, press: press, reset: reset, undos: function () { return undoList; }, on: function () { return undoOn; }, home: paintHome, code: function () { return code; }, toCode: toCode, name: function (st, k) { roster = [st]; pickKind = k; pickStaff(st.id); } };';
const CODE = SRC.slice(0, SRC.lastIndexOf(TAIL)) + HOOK + SRC.slice(SRC.lastIndexOf(TAIL));

let SKEW = 0;
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(Date.now() + SKEW); } static now() { return Date.now() + SKEW; } }
function load() {
  const dom = makeDoc(), store = new Map(), calls = [], timers = [], answers = {};
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const client = { rpc(name, args) { calls.push({ name, args }); const f = answers[name]; return f ? f(args) : Promise.resolve({ data: { ok: true, staff: [], items: [] }, error: null }); } };
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date: FakeDate, RegExp, Error, Uint8Array, isNaN, parseInt,
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, setInterval() { return 0; },
    crypto: require('crypto').webcrypto, localStorage: ls, navigator: { onLine: true },
    document: { getElementById: dom.getElementById, createElement: dom.createElement, createTextNode: dom.createTextNode, querySelector: dom.querySelector, querySelectorAll: () => [], addEventListener() {}, visibilityState: 'visible' },
    addEventListener() {}, location: { pathname: '/kintai-clock.html', reload() {} },
    sessionStorage: { getItem: () => null, setItem() {} }, fetch: () => Promise.reject(new Error('no fetch')),
    KintaiCalc: CALC,
    SUAppGate: { run() { return new Promise(() => {}); } },   /* 門番の後（bind・定期の読み直し）は動かさない */
    SUAuth: { client: () => client }
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { filename: 'kintai-clock.js' });
  const panel = () => dom.getElementById('k-panel');
  return { C: ctx.__clk, store, calls, answers, timers, dom, panel, q: () => JSON.parse(store.get('kintai_clock_queue') || '[]') };
}
const asData = (v) => ({ data: v, error: null });
const WHO = (name) => ({ code: '1234', name: name || '架空 一郎', state: 'none', flow: 'code', today: false, onShift: false });
const AT = new Date().toISOString();
/* 打刻を1件、記録できた所まで進める（返すのは控えの番号） */
async function punchOk(L, kind, ans, name) {
  L.answers.kintai_clock_punch = () => Promise.resolve(asData(Object.assign({ ok: true, at: AT, name: name || '架空 一郎', kind, dup: false }, ans || {})));
  L.C.set({ who: WHO(name), view: 'who' });
  L.C.punch(kind, true);
  await settle();
  const sent = L.calls.filter((c) => c.name === 'kintai_clock_punch');
  return sent[sent.length - 1].args.p_client_id;
}
function type(L, s) { s.split('').forEach((ch) => L.C.press(ch)); }
const undoCalls = (L) => L.calls.filter((c) => c.name === 'kintai_clock_undo');

(async () => {
  console.log('\n— 1. 記録できた打刻にだけ「いまの打刻を取り消す」を出す —');
  {
    const L = load();
    const cid = await punchOk(L, 'in');
    const b = L.panel().querySelector('[data-k="undo"]');
    t('完了の画面に「いまの打刻を取り消す」が出る（控えの番号つき）', L.C.view() === 'done' && !!b && b.textContent === 'いまの打刻を取り消す' && b.getAttribute('data-u') === cid && b.tagName === 'BUTTON', L.panel().innerHTML);
    t('覚えるのはメモリだけ（端末の控えに名前・取り消しの一覧を書かない）', L.C.undos().length === 1 && ![...L.store.values()].join('|').includes('架空') && ![...L.store.keys()].some((k) => /undo/i.test(k)), [...L.store.keys()]);
    L.C.reset();
    const hb = L.panel().querySelector('[data-k="undo"]');
    t('その後の待受にも出る（だれの・どの打刻かを添える）', L.C.view() === 'home' && !!hb && /^いまの打刻を取り消す（架空 一郎 さん・出勤 \d{1,2}:\d{2}）$/.test(hb.textContent) && hb.getAttribute('data-u') === cid, hb && hb.textContent);
    t('「名前が出ない時は 番号で打刻」は今までどおり出る', !!L.panel().querySelector('.h-code[data-k="bycode"]'));
    SKEW = 4000 + 60000 + 1000; L.C.home('');
    t('完了の4秒＋1分を過ぎたら待受に出さない', !L.panel().querySelector('[data-k="undo"]') && L.C.undos().length === 0);
    L.C.startUndo(cid);
    t('期限を過ぎてから押しても開かず、事務所へ案内する', L.C.view() === 'home' && /時間が過ぎたため、ここでは取り消せません。取り消しは事務所に頼んでください。/.test(L.panel().textContent) && undoCalls(L).length === 0);
    SKEW = 0;
  }
  {
    const L = load();
    await punchOk(L, 'out', { dup: true });
    t('少し前の同じ打刻をそのままにした時（dup）は出さない', L.C.view() === 'done' && !L.panel().querySelector('[data-k="undo"]') && L.C.undos().length === 0);
    const M = load();
    M.answers.kintai_clock_punch = () => Promise.reject(new Error('Failed to fetch'));
    M.C.set({ who: WHO(), view: 'who' }); M.C.punch('in', true); await settle();
    t('控えただけ（まだ届いていない）の打刻には出さない', M.C.view() === 'done' && /出勤を控えました/.test(M.panel().textContent) && !M.panel().querySelector('[data-k="undo"]') && M.C.undos().length === 0);
    const N = load();
    for (const k of ['in', 'out', 'in', 'out']) { await punchOk(N, k); N.C.reset(); }
    t('覚えるのは新しい順に3つまで', N.C.undos().length === 3 && N.panel().querySelectorAll('[data-k="undo"]').length === 3 && /退勤/.test(N.panel().querySelectorAll('[data-k="undo"]')[0].textContent));
  }

  console.log('\n— 2. 本人のパスコードを入れ直して取り消す —');
  {
    const L = load();
    L.store.set('su_device_key', 'abcdef0123456789');
    const cid = await punchOk(L, 'in');
    L.C.startUndo(cid);
    t('取り消しの画面に移る（名前・種類・時刻と、本人のパスコードの案内）', L.C.view() === 'undo' && /出勤 \d{1,2}:\d{2} 架空 一郎 さん/.test(L.panel().querySelector('.who').textContent) && L.dom.getElementById('k-lbl').textContent === 'この打刻を取り消します。本人のパスコードを入れてください' && /やめる（取り消さない）/.test(L.panel().textContent), L.panel().textContent);
    type(L, '12A4');
    t('入れたパスコードは全部●で隠す（1文字も画面に出さない）', L.dom.getElementById('k-code').textContent === '●●●●' && !/12A4/.test(L.panel().innerHTML));
    const d = {}; d.p = new Promise((ok) => { d.ok = ok; });
    L.answers.kintai_clock_undo = () => d.p;
    L.C.press('ok'); await settle();
    const u = undoCalls(L);
    t('送るのは控えの番号・パスコード・端末の印だけ', u.length === 1 && JSON.stringify(Object.keys(u[0].args).sort()) === '["p_client_id","p_code","p_device"]' && u[0].args.p_client_id === cid && u[0].args.p_code === '12A4' && u[0].args.p_device === 'abcdef0123456789', u[0] && u[0].args);
    t('送っている間は「取り消しています…」（出勤・退勤を押せない間）', L.C.view() === 'wait' && /取り消しています…/.test(L.panel().textContent));
    d.ok(asData({ ok: true, kind: 'in', at: AT, dup: false })); await settle();
    t('取り消せたら完了の画面で知らせ、事務所の画面に残ることを伝える', L.C.view() === 'done' && L.panel().querySelector('.d-kind').textContent === '出勤を取り消しました' && /事務所の画面に「本人が取り消した」と残ります。押し直す時は、もう一度打刻してください。/.test(L.panel().textContent) && L.panel().className.indexOf('tone-undo') >= 0, L.panel().textContent);
    t('取り消した打刻は一覧から外す・今日の打刻を読み直す・取り消すボタンは出さない', L.C.undos().length === 0 && !L.panel().querySelector('[data-k="undo"]') && L.calls.some((c) => c.name === 'kintai_clock_recent'));
    t('取り消しは端末の控えに何も足さない', L.q().length === 0 && !L.store.has('kintai_clock_failed'));
  }

  console.log('\n— 3. 断られた時 —');
  {
    const L = load();
    const cid = await punchOk(L, 'out');
    L.C.startUndo(cid);
    L.answers.kintai_clock_undo = () => Promise.resolve(asData({ ok: false, error: 'mismatch' }));
    type(L, '9999'); L.C.press('ok'); await settle();
    t('パスコード違い: 取り消しの画面に戻り、あと2回と知らせる（入れた番号は消す）', L.C.view() === 'undo' && /パスコードが違います。もう一度入れてください（あと 2 回）。/.test(L.panel().textContent) && L.C.code() === '' && L.C.undos().length === 1, L.panel().textContent);
    type(L, '9998'); L.C.press('ok'); await settle();
    type(L, '9997'); L.C.press('ok'); await settle();
    t('3回違えば待受へ戻し、事務所へ案内する（もう出さない）', L.C.view() === 'home' && /パスコードが3回違いました。取り消しは事務所に頼んでください。/.test(L.panel().textContent) && L.C.undos().length === 0 && !L.panel().querySelector('[data-k="undo"]') && undoCalls(L).length === 3, L.panel().textContent);
  }
  {
    /* 違えた回数は打刻ごとに持つ: やめて開き直しても数え直さない（反証レビュー 2026-12-30） */
    const L = load();
    const cid = await punchOk(L, 'out');
    L.answers.kintai_clock_undo = () => Promise.resolve(asData({ ok: false, error: 'mismatch' }));
    L.C.startUndo(cid); type(L, '9999'); L.C.press('ok'); await settle();
    type(L, '9998'); L.C.press('ok'); await settle();
    L.C.reset(); L.C.startUndo(cid);
    const back = L.C.view();
    t('開き直した取り消しの画面に、残りの回数を出す', /パスコードを入れてください（あと 1 回）。/.test(L.panel().textContent), L.panel().textContent);
    type(L, '9997'); L.C.press('ok'); await settle();
    t('2回違えて、やめて開き直しても、3回目で待受へ戻して事務所へ案内する', back === 'undo' && L.C.view() === 'home' && /パスコードが3回違いました。取り消しは事務所に頼んでください。/.test(L.panel().textContent) && L.C.undos().length === 0 && undoCalls(L).length === 3, [back, L.C.view(), undoCalls(L).length]);
    const L2 = load();
    const c1 = await punchOk(L2, 'out');
    L2.answers.kintai_clock_undo = () => Promise.resolve(asData({ ok: false, error: 'mismatch' }));
    L2.C.startUndo(c1); type(L2, '9999'); L2.C.press('ok'); await settle();
    L2.C.reset();
    t('違えた回数は端末の控えに書かない（メモリだけ）', ![...L2.store.values()].some((v) => /fails/.test(v)));
    {
      const L3 = load();
      const c3 = await punchOk(L3, 'out');
      L3.answers.kintai_clock_undo = () => Promise.resolve(asData({ ok: false, error: 'mismatch' }));
      for (let i = 0; i < 3; i++) { L3.C.startUndo(c3); type(L3, '9999'); L3.C.press('ok'); L3.C.reset(); await settle(); }
      t('答えを待つ間に待受へ戻っても、違えた回数は数える（3回で取り消しの帯を出さない）', L3.C.undos().length === 0 && undoCalls(L3).length === 3 && !L3.panel().querySelector('[data-k="undo"]'), [L3.C.undos().length, undoCalls(L3).length]);
    }
    t('期限が来て帯を描き直した直後は、枠の中の押し（取り消し・番号で打刻）だけを重ね押しとして無視する形になっている',
      /var before = scrollPos\(\);\s+homeBody\(\); bandAt = Date\.now\(\);\s+if \(scrollPos\(\) !== before\) paintAt = bandAt;/.test(SRC)
      && /: !tooSoon\(\) && !bandSoon\(\)\) startUndo\(/.test(SRC) && /if \(k === 'bycode'\) \{ if \(!tooSoon\(\) && !bandSoon\(\)\) toCode\(\); return; \}/.test(SRC));
    t('帯が消えた直後でも「出勤」「退勤」の押しは止めない（帯の印 bandAt を見るのは枠の中の2つと、狭い幅で一緒に上へ詰まる「送れなかった打刻」だけ・画面の入れ替わりの印 paintAt は動かさない）',
      (SRC.match(/bandSoon\(\)/g) || []).length === 4 && /if \(!busyView\(\) && !bandSoon\(\)\) paintFailed\(\);/.test(SRC) && (SRC.match(/bandAt = /g) || []).length === 2 && !/homeBody\(\); paintAt = /.test(SRC));
    t('下へ送ってある時に帯が消えて送りの位置が詰まった時だけ、全部の押しを無視する（左の区画と頁全体の位置を見る）', /function scrollPos\(\) \{[\s\S]{0,260}querySelector\('\.k-left'\)[\s\S]{0,200}scrollingElement/.test(SRC));
  }
  for (const [er, re, keep] of [['late', /時間が過ぎたため、ここでは取り消せません。取り消しは事務所に頼んでください。/, 0], ['already', /この打刻は、もう取り消されています。/, 0],
    ['locked', /この月は締めてあるため、ここでは取り消せません。事務所に知らせてください。/, 0], ['notfound', /この打刻は見つかりませんでした。事務所に知らせてください。/, 0],
    ['busy', /番号の間違いが続いたため、少しの間 確かめを止めています。取り消しは事務所に頼んでください。/, 1], ['weird', /うまくいきませんでした。取り消しは事務所に頼んでください。/, 0]]) {
    const L = load();
    const cid = await punchOk(L, 'in');
    L.C.startUndo(cid);
    L.answers.kintai_clock_undo = () => Promise.resolve(asData({ ok: false, error: er }));
    type(L, '1234'); L.C.press('ok'); await settle();
    t(er + ': 待受へ戻し、職員に分かる文で知らせる（内部の語を出さない）', L.C.view() === 'home' && re.test(L.panel().textContent) && L.C.undos().length === keep && !new RegExp(er).test(L.panel().textContent), L.panel().textContent);
  }
  {
    /* 締めの作業と重なった時（wait）: ボタンを残して、少し待ってからもう一度押してもらう */
    const W = load();
    const cw = await punchOk(W, 'in');
    W.C.startUndo(cw);
    W.answers.kintai_clock_undo = () => Promise.resolve(asData({ ok: false, error: 'wait' }));
    type(W, '1234'); W.C.press('ok'); await settle();
    t('締めの作業と重なった時: ボタンを残して、少し待ってからもう一度と知らせる', W.C.view() === 'home' && /事務所が締めの作業をしているため、いまは取り消せません。少し待ってから、もう一度押してください。/.test(W.panel().textContent) && W.C.undos().length === 1, W.panel().textContent);
  }
  {
    const L = load();
    const cid = await punchOk(L, 'in');
    L.C.startUndo(cid);
    L.answers.kintai_clock_undo = () => Promise.reject(new Error('Failed to fetch'));
    type(L, '1234'); L.C.press('ok'); await settle();
    t('通信できない時: 取り消しは控えない（後から自動で取り消さない）・もう一度押せるよう残す', L.C.view() === 'home' && /通信できないため、取り消せたか確かめられませんでした。もう一度「いまの打刻を取り消す」を押して確かめるか、事務所に頼んでください。/.test(L.panel().textContent) && L.q().length === 0 && L.C.undos().length === 1 && !!L.panel().querySelector('[data-k="undo"]'), L.panel().textContent);
    const M = load();
    const c2 = await punchOk(M, 'in');
    M.C.startUndo(c2);
    M.answers.kintai_clock_undo = () => Promise.reject({ code: 'PGRST202', message: 'no function' });
    type(M, '1234'); M.C.press('ok'); await settle();
    t('口がまだ無い時（統合 0277 の前）: 事務所へ案内し、以後はボタンを出さない', M.C.view() === 'home' && /この端末では、まだ取り消しを使えません。取り消しは事務所に頼んでください。/.test(M.panel().textContent) && M.C.on() === false && M.C.undos().length === 0);
    await punchOk(M, 'out');
    t('… 次の打刻の完了の画面にも出さない（今までの画面のまま）', M.C.view() === 'done' && !M.panel().querySelector('[data-k="undo"]'));
  }
  {
    const L = load();
    const cid = await punchOk(L, 'in');
    L.C.startUndo(cid);
    const d = {}; d.p = new Promise((ok) => { d.ok = ok; });
    L.answers.kintai_clock_undo = () => d.p;
    type(L, '1234'); L.C.press('ok'); await settle();
    L.C.reset();   /* 返事の前に画面が待受へ戻った（30秒触らなかった時と同じ） */
    d.ok(asData({ ok: true, kind: 'in', at: AT })); await settle();
    t('返事の前に待受へ戻っても、取り消せた打刻は一覧から外す（遅れた返事で画面は替えない）', L.C.view() === 'home' && L.C.undos().length === 0);
    const M = load();
    const c2 = await punchOk(M, 'in');
    M.C.startUndo(c2);
    M.C.press('home');   /* press は番号のボタンだけ（やめるは押した時の処理が reset を呼ぶ） */
    M.C.reset();
    t('「やめる」で待受へ戻る（取り消さない・口を呼ばない）', M.C.view() === 'home' && undoCalls(M).length === 0 && M.C.undos().length === 1);
  }

  console.log('\n— 4. 部品の組み立て（HTML の文字列を組まない） —');
  {
    const EVIL = '架空<img src=x onerror=alert(1)>"\'&';
    const L = load();
    const cid = await punchOk(L, 'in', null, EVIL);
    t('完了の画面: 名前の中の部品の形の文字は、文字として出るだけ（部品にならない）', L.panel().querySelector('.d-name').textContent === EVIL + ' さん' && !L.panel().querySelector('img') && /&lt;img/.test(L.panel().innerHTML));
    L.C.reset();
    t('待受の取り消すボタン: 同じく文字として出るだけ', !L.panel().querySelector('img') && L.panel().querySelector('[data-k="undo"]').textContent.includes(EVIL));
    L.C.startUndo(cid);
    t('取り消しの画面: 同じく文字として出るだけ', !L.panel().querySelector('img') && L.panel().querySelector('.who').textContent.includes(EVIL));
    t('偽の画面は innerHTML への代入を例外にする（文字列を組む形へ戻ったら落ちる）', (() => { try { L.panel().innerHTML = '<p>x</p>'; return false; } catch (e) { return true; } })());
    const src = SRC.replace(/\/\*[\s\S]*?\*\//g, '');
    t('kintai-clock.js に innerHTML・insertAdjacentHTML・outerHTML・document.write が無い', !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(SRC));
    t('取り消しの一覧・名前を端末（localStorage・sessionStorage）に書く所が無い', !/setItem\([^)]*undo/i.test(src) && (src.match(/localStorage\.setItem\(/g) || []).length === (src.match(/localStorage\.setItem\((key|O_KEY|'su_device_key')/g) || []).length, src.match(/localStorage\.setItem\([^,]*/g));
  }

  console.log('\n— 6. 3回続けて合わなかった人への案内（本人指示 2026-12-31・文は一字も変えない） —');
  {
    const ASK = '事務所でパスコードをはじめの物へ戻せます', has = (L) => L.panel().textContent.includes(ASK);
    const L = load();
    L.answers.kintai_clock_roster = () => Promise.resolve(asData({ ok: true, staff: [] }));
    L.answers.kintai_clock_check = () => Promise.resolve(asData({ ok: false, error: 'mismatch' }));
    L.C.name({ id: 's1', name: '架空 一郎' }, 'in');
    const seen = [];
    for (let i = 0; i < 3; i++) { type(L, '9999'); L.C.press('ok'); await settle(); seen.push(has(L)); }
    t('名前から: 1・2回目は出さず、3回目に最初の画面で出す', seen.join() === 'false,false,true' && L.C.view() === 'home' && /パスコードが3回違いました。もう一度、名前から選んでください。事務所でパスコードをはじめの物へ戻せます。/.test(L.panel().textContent), [seen, L.panel().textContent]);
    const N = load(); let ans = { ok: false, error: 'notfound' };
    N.answers.kintai_clock_lookup = () => (ans === 'net' ? Promise.reject(new Error('Failed to fetch')) : Promise.resolve(asData(ans)));
    N.C.toCode();
    const s2 = [], go = async () => { type(N, '9999'); N.C.press('ok'); await settle(); };
    for (let i = 0; i < 4; i++) { await go(); s2.push(has(N)); }
    t('番号から: 3回目から出し、番号の画面のまま', s2.join() === 'false,false,true,true' && N.C.view() === 'code' && /その番号は見つかりませんでした。/.test(N.panel().textContent), s2);
    N.C.reset(); N.C.toCode(); await go();
    t('最初の画面へ戻ると数え直す（次の人には出さない）', !has(N));
    N.C.reset(); N.C.toCode(); await go(); await go(); ans = { ok: false, error: 'many' }; await go();
    t('同じ番号が2人いる時は数えない・案内も出さない', !has(N) && /同じ番号の人が2人以上います/.test(N.panel().textContent));
    t('打刻の画面に QR コードを出さない（部品を読まない・文字にも書かない・本人指示 2026-12-31）', !/su-qr|SUQr|QR ?コード/i.test((SRC + fs.readFileSync(path.join(ROOT, 'kintai-clock.html'), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')));
    t('番号の決まり（誕生日・月日）を打刻の画面に書かない', !/誕生日|月日4桁|生年月日/.test((SRC + fs.readFileSync(path.join(ROOT, 'kintai-clock.html'), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')));
  }

  console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('✗ 例外: ' + (e && e.stack || e)); process.exit(1); });
