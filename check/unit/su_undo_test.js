/* su-undo.js（Command＋Z で、画面に今ある「元に戻す」のボタンを押す・2027-01-01 本人指示）の試験。
 * 架空の window / document で動かす（外へは通信しない）。確かめるのは「キーを押した時に、どのボタンが何回押され、既定の動きが止まるか」だけ:
 *   入力欄の中では押さず既定も止めない／押せるボタンは1回だけ押して既定を止める／無い・押せない・隠れている・覆われている時は何もしない／
 *   Shift・Alt 付き・変換中・押しっぱなし・ほかの処理が先に受けた時は動かない／大文字 Z・Ctrl でも動く／崩れた書き方でも例外なし／
 * 画面の外のボタンは窓が開いていない時だけ（data-block に書いた窓も・ボタンを含む窓と閉じた窓は数えない）／候補が複数の時の選び方／data-undo-fresh のボタンは、出た後に別の操作があったら押さない／2回読み込んでも1回しか押さない
 * 実行: node check/unit/su_undo_test.js（本物のブラウザでの通しは check/undo_e2e.mjs） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.resolve(__dirname, '..', '..', 'su-undo.js'), 'utf8');
let ok = 0, ng = 0;
function t(name, cond, extra){ if(cond){ ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }

/* els: [{ sel:'#a', x,y（左上）, w,h, disabled, hidden（自分か先祖の hidden）, noRect, visibility, display, gone（DOM から外れた） }]（並びは DOM の順）
   opt.attr: 読み込みの行の data-undo／opt.cover: 上に載っている覆い（true＝画面の全部）／opt.dialog・opt.modal: 開いている窓／opt.modalShown: false なら隠れている窓
   opt.block: 読み込みの行の data-block／opt.boxes: それに合う要素 [{ sel, shown（false なら閉じている）, has（中に含むボタンの sel） }] */
function makeEnv(opt){
  const listeners = [], heard = [], writes = [], clicks = [];
  const mk = (o, i) => {
    const r = { left: o.x == null ? 10 : o.x, top: o.y == null ? 10 + i * 60 : o.y, width: o.w || 100, height: o.h || 44 };
    const kid = { parent: null };
    const e = { tagName: 'BUTTON', sel: o.sel, i, disabled: !!o.disabled, isConnected: !o.gone, kid,
      closest(s){ return s === '[hidden]' && o.hidden ? {} : null; },
      getClientRects(){ return o.noRect ? [] : [r]; }, getBoundingClientRect(){ return r; },
      contains(x){ return x === e || x === kid; }, hasAttribute(k){ return k === 'data-undo-skip' && !!o.skip; },
      compareDocumentPosition(b){ return b.i > i ? 4 : 2; },
      click(){ clicks.push(o.sel); }, css: { visibility: o.visibility || 'visible', display: o.display || 'block' }, r };
    return e;
  };
  const els = (opt.els || []).map(mk);
  const modal = { tagName: 'DIV', isConnected: true, closest(){ return null; }, getClientRects(){ return opt.modalShown === false ? [] : [{}]; }, css: { visibility: 'visible', display: 'block' } };
  const boxes = (opt.boxes || []).map((o) => ({ tagName: 'DIV', sel: o.sel, isConnected: true, closest(){ return null; }, contains(x){ return !!o.has && !!x && x.sel === o.has; },
    getClientRects(){ return o.shown === false ? [] : [{}]; }, css: { visibility: 'visible', display: 'block' } }));
  const body = { tagName: 'BODY' };
  const document = { body, activeElement: body,
    currentScript: { getAttribute(k){ return k === 'data-undo' ? opt.attr : k === 'data-block' && opt.block != null ? opt.block : k === 'data-undo-fresh' && opt.fresh != null ? opt.fresh : null; } },
    querySelectorAll(s){
      if(/\[\[|^>|:::/.test(s)) throw new Error('SyntaxError');
      if(s === '[aria-modal="true"]') return opt.modal ? [modal] : [];
      return els.concat(boxes).filter((e) => e.sel === s);
    },
    querySelector(s){ return s === 'dialog[open]' && opt.dialog ? {} : null; },
    elementFromPoint(x, y){
      if(opt.cover) return { tagName: 'DIV' };
      const hit = els.filter((e) => x >= e.r.left && x < e.r.left + e.r.width && y >= e.r.top && y < e.r.top + e.r.height).pop();
      return hit ? (opt.inner ? hit.kid : hit) : body;
    },
    addEventListener(ev, fn, cap){ heard.push(ev); listeners.push({ ev, fn, cap: cap === true }); } };
  const fire = (ev, e) => { [true, false].forEach((c) => listeners.forEach((l) => { if(l.ev === ev && l.cap === c) l.fn(e); })); };   // capture が先
  const store = { setItem(k){ writes.push(k); }, getItem(){ return null; } };
  const win = { document, innerWidth: 1000, innerHeight: 700, localStorage: store, sessionStorage: store, getComputedStyle: (e) => e.css };
  win.window = win;
  const ctx = vm.createContext(win);
  const env = { win, els, heard, clicks,
    act(type, o){ fire(type, Object.assign({ type, target: body, key: undefined }, o)); return env; },   /* 別の操作（押す・打つ） */
    remake(i){ els[i] = mk(opt.els[i], i); return env; },   /* 画面がボタンを作り直した */
    writes, body, document,
    load(){ vm.runInContext(SRC, ctx); return env; },
    press(o){ const e = Object.assign({ type: 'keydown', key: 'z', metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, isComposing: false, repeat: false, defaultPrevented: false, target: document.activeElement,
      preventDefault(){ this.defaultPrevented = true; } }, o); const was = e.defaultPrevented; fire('keydown', e); return { n: clicks.length, stopped: !was && e.defaultPrevented }; } };
  return env;
}
const one = (o) => makeEnv(Object.assign({ attr: '#a', els: [{ sel: '#a' }] }, o)).load();
const quiet = (r) => r.n === 0 && !r.stopped;

console.log('su-undo.js');
{
  const E = one();
  const r = E.press();
  t('押せるボタンがある: 1回だけ押して、既定の動きを止める', r.n === 1 && r.stopped, r);
  E.press();
  t('もう一度押すと、もう1回押す', E.clicks.length === 2);
  t('端末に何も書かない', E.writes.length === 0);
  t('Ctrl＋Z（Windows）でも動く', one().press({ metaKey: false, ctrlKey: true }).n === 1);
  t('大文字 Z（CapsLock）でも動く', one().press({ key: 'Z' }).n === 1);
  t('ボタンの中の絵や字が上にある時も押せる', one({ inner: true }).press().n === 1);
}
for (const [what, target] of [['1行の欄', { tagName: 'INPUT' }], ['複数行の欄', { tagName: 'TEXTAREA' }], ['選ぶ欄', { tagName: 'SELECT' }], ['書ける所（contentEditable）', { tagName: 'DIV', isContentEditable: true }]]) {
  t('入力欄の中（' + what + '）: 押さず、既定の動きも止めない', quiet(one().press({ target })));
}
{
  const E = one(); E.document.activeElement = { tagName: 'INPUT' };
  t('出来事の相手が別でも、手元が入力欄なら押さない', quiet(E.press({ target: E.body })));
}
for (const [what, o] of [['無い', { els: [] }], ['押せない印（disabled）', { els: [{ sel: '#a', disabled: true }] }], ['自分か外側が hidden', { els: [{ sel: '#a', hidden: true }] }],
  ['画面に描かれていない', { els: [{ sel: '#a', noRect: true }] }], ['見えない（visibility）', { els: [{ sel: '#a', visibility: 'hidden' }] }], ['見えない（display）', { els: [{ sel: '#a', display: 'none' }] }],
  ['DOM から外れた', { els: [{ sel: '#a', gone: true }] }], ['上に窓や覆いが載っている', { cover: true }], ['data-undo が無い', { attr: null }], ['data-undo が空', { attr: ' , ' }]]) {
  t('ボタンが' + what + ': 何もしない（既定の動きも止めない）', quiet(one(o).press()));
}
for (const [what, k] of [['Shift 付き（やり直しのキー）', { shiftKey: true, key: 'Z' }], ['Alt 付き', { altKey: true }], ['Command も Ctrl も無い', { metaKey: false }], ['ほかの字', { key: 'x' }], ['変換中', { isComposing: true }], ['押しっぱなしの続き', { repeat: true }], ['ほかの処理が先に受けた', { defaultPrevented: true }], ['字の無い出来事', { key: undefined }]]) {
  t(what + ': 動かない', quiet(one().press(k)));
}
{
  const E = makeEnv({ attr: '[[bad,#a', els: [{ sel: '#a' }] });
  let threw = false; try { E.load(); } catch (e) { threw = true; }
  const r = E.press();
  t('崩れた書き方が混ざっても例外を出さず、ほかのボタンは使える', !threw && r.n === 1, r);
  t('崩れた書き方だけの時は何もしない', quiet(makeEnv({ attr: '[[bad', els: [{ sel: '#a' }] }).load().press()));
}
{
  const away = [{ sel: '#a', y: 2000 }];
  t('画面の外（送った先）のボタン: 窓が無ければ押す', one({ els: away }).press().n === 1);
  t('画面の外のボタン: dialog の窓が開いていれば押さない', quiet(one({ els: away, dialog: true }).press()));
  t('画面の外のボタン: aria-modal の窓が見えていれば押さない', quiet(one({ els: away, modal: true }).press()));
  t('画面の外のボタン: aria-modal の窓が隠れていれば押す', one({ els: away, modal: true, modalShown: false }).press().n === 1);
  t('窓の中にあって見えているボタン: 窓が開いていても押す', one({ dialog: true, modal: true }).press().n === 1);
}
{
  const away = [{ sel: '#a', y: 2000 }], W = (o) => one(Object.assign({ els: away, block: '.w', boxes: [{ sel: '.w' }] }, o)).press();
  t('data-block の窓が開いている: 画面の外のボタンを押さない', quiet(W()));
  t('data-block の窓が閉じている: 押す', W({ boxes: [{ sel: '.w', shown: false }] }).n === 1);
  t('data-block の窓がボタンを中に含む: 数えないので押す', W({ boxes: [{ sel: '.w', has: '#a' }] }).n === 1);
  t('含む窓と別に、もう1つ開いている: 押さない', quiet(W({ boxes: [{ sel: '.w', has: '#a' }, { sel: '.w' }] })));
  t('data-block が無い: 同じ要素があっても今までどおり押す', W({ block: null }).n === 1);
  t('data-block が空: 今までどおり押す', W({ block: ' , ' }).n === 1);
  t('data-block に崩れた書き方が混ざる: 飛ばして、ほかの窓は見る', quiet(W({ block: '[[bad,.w' })));
  t('data-block が崩れた書き方だけ: 今までどおり押す', W({ block: '[[bad' }).n === 1);
  t('data-block があっても、画面の中に見えているボタンは押す', W({ els: [{ sel: '#a' }] }).n === 1);
}
{
  const two = (els, attr) => { const E = makeEnv({ attr: attr || '#a,#b', els }).load(); E.press(); return E.clicks.join(); };
  t('押せる物が2つ: 後ろの1つだけを押す', two([{ sel: '#a' }, { sel: '#b' }]) === '#b');
  t('書いた順ではなく画面の並びで選ぶ', two([{ sel: '#a' }, { sel: '#b' }], '#b,#a') === '#b');
  t('見えている物を、画面の外の物より先に選ぶ', two([{ sel: '#a' }, { sel: '#b', y: 2000 }]) === '#a');
  t('どちらも画面の外: 後ろの1つだけを押す', two([{ sel: '#a', y: 2000 }, { sel: '#b', y: 3000 }]) === '#b');
  t('片方が隠れている: 出ている方を押す', two([{ sel: '#a' }, { sel: '#b', hidden: true }]) === '#a');
}
{
  const F = (o) => one(Object.assign({ fresh: '#a' }, o)), n = (E) => E.press().n;
  t('fresh: 出た直後は押す', n(F()) === 1);
  for (const [what, type, o] of [['別の場所を押した', 'pointerdown', {}], ['別のキーを押した', 'keydown', { key: 'Enter' }], ['欄に打った', 'input', {}], ['変換を始めた', 'compositionstart', {}]]) {
    t('fresh: ' + what + '後は押さず、既定の動きも止めない', quiet(F().act(type, o).press()));
    t('fresh の無いボタン: ' + what + '後も今までどおり押す', n(one().act(type, o)) === 1);
  }
  for (const key of ['Meta', 'Control', 'Shift', 'Alt']) t('fresh: ' + key + ' だけを押してからでも押す', n(F().act('keydown', { key })) === 1);
  const B = F(); t('fresh: ボタンの上を押しただけでは古くならない', n(B.act('pointerdown', { target: B.els[0] })) === 1);
  const K = F(); t('fresh: ボタンの中の字の上でも古くならない', n(K.act('pointerdown', { target: K.els[0].kid })) === 1);
  t('fresh: 古くなった後に作り直されたら押す', n(F().act('pointerdown').remake(0)) === 1);
  t('fresh: 操作の時にまだ出ていなければ古くならない', (() => { const o = { sel: '#a', hidden: true }, E = F({ els: [o] }); E.act('pointerdown'); o.hidden = false; return n(E); })() === 1);
  t('fresh: 画面が自分で出した出来事（人の操作でない）では古くならない', n(F().act('input', { isTrusted: false })) === 1);
  t('fresh: 画面の外にあっても古くなる', quiet(F({ els: [{ sel: '#a', y: 2000 }] }).act('pointerdown').press()));
  t('fresh: 続けて Command＋Z を押しても、そのキーでは古くならない', (() => { const E = F(); E.press(); return E.press().n; })() === 2);
  const M = makeEnv({ attr: '#a,#b', fresh: '#b', els: [{ sel: '#a' }, { sel: '#b' }] }).load(); M.act('pointerdown').press();
  t('fresh は書いたボタンだけ: 古い方を外し、もう片方を押す', M.clicks.join() === '#a', M.clicks);
  t('fresh に崩れた書き方が混ざっても、ほかは効く', quiet(F({ fresh: '[[bad,#a' }).act('pointerdown').press()));
  t('fresh の無い画面の受け手は keydown の1つだけ', one().heard.join() === 'keydown', one().heard);
  const seq = (E) => E.win.SUUndo.seq(), S = F(), s0 = seq(S);
  S.act('keydown', { key: 'Meta' }).act('input', { isTrusted: false }).press();
  t('seq: 修飾キーだけ・Command＋Z 自身・画面が出した出来事では進まない', s0 === 0 && seq(S) === s0, seq(S));
  S.act('pointerdown').act('keydown', { key: 'Enter' }).act('input').act('compositionstart');
  t('seq: 押す・打つ・変換のたびに1つ進む', seq(S) === s0 + 4, seq(S));
  t('seq: ボタンが出ていない時も進む', (() => { const E = F({ els: [] }); E.act('pointerdown'); return seq(E); })() === 1);
  t('seq: fresh の無い画面では、いつも 0', (() => { const E = one(); E.act('pointerdown'); return seq(E); })() === 0);
  t('data-undo-skip の付いたボタン: 押さず、既定の動きも止めない', quiet(F({ els: [{ sel: '#a', skip: true }] }).press()));
  t('renew: 同じ要素でも、出し直したと知らせれば押す・その後の別の操作でまた古くなる', (() => { const E = F().act('pointerdown'); E.win.SUUndo.renew(E.els[0]); const a = n(E); return a === 1 && E.act('pointerdown').press().n === 1; })());
  t('renew: fresh の無い画面・要素が無い時も例外を出さない', (() => { one().win.SUUndo.renew({}); F().win.SUUndo.renew(null); return true; })());
  t('fresh: 端末に何も書かない', (() => { const E = F(); E.act('pointerdown').press(); return E.writes.length; })() === 0);
}
{
  const E = makeEnv({ attr: '#a', els: [{ sel: '#a' }] }).load().load();
  t('2回読み込んでも、キー1回で1回しか押さない', E.press().n === 1);
}
console.log('\n合計: ' + ok + ' 件成功 / ' + ng + ' 件失敗');
process.exit(ng ? 1 : 0);
