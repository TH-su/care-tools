/* 消耗品管理（supplies.html）の「直して入れ直した出庫」「遅れて届いた品目の応答」「断られた出庫の入力」の試験（2026-12-03）
   守ること:
     3 出庫を送れなかった後、品目・種類・提供先が同じまま中身を直して入れ直す（新しい番号で送る）時は、前の出庫を
       送信待ち（spl_pending）から外し、「前の出庫は送り直しません。入出庫の一覧に無ければ入れ直してください」を出す
       （成功・失敗のどちらの後も残す）。次に開いた時に前の出庫が送られて二重にならないため。
       別の品目・別の方の出庫は別の記録なので、前の控えは残して知らせない（外すと届いていない出庫が失われる）。
       入庫は送信待ちに無いので知らせない
     4 品目 A の価格の履歴・入出庫の応答が、B（または開き直した A）の詳細に出ない
     5 断られた（rejected）出庫がある時は入力欄を空にしない（全部が入った・登録済みの時だけ空にする）
   画面の実関数を名前で切り出し、入力欄と通信は架空のものに差し替えて呼ぶ。実データなし（品目は「見本品A」「見本品B」）。
   実行: node check/unit/supplies_late_reply_test.js（読む HTML は SPL_HTML で差し替えられる） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(process.env.SPL_HTML || path.join(__dirname, '..', '..', 'supplies.html'), 'utf8');

/* 関数を名前で切り出す（supplies_retry_same_id_test.js と同じ数え方） */
function grabFn(name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('関数が見つかりません: ' + name);
  let depth = 0, seen = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { for (i++; i < src.length && src[i] !== c; i++) { if (src[i] === '\\') i++; } continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = (e < 0) ? src.length : e + 1; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = (e < 0) ? src.length : e; continue; }
    if (c === '{') { depth++; seen = true; } else if (c === '}') { depth--; if (seen && depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('関数の終わりが見つかりません: ' + name);
}

let ok = 0, ng = 0;
function t(label, cond, detail) {
  if (cond) { ok++; process.stdout.write('  ✓ ' + label + '\n'); }
  else { ng++; process.stdout.write('  ✗ ' + label + (detail !== undefined ? ('\n    実際: ' + JSON.stringify(detail)) : '') + '\n'); }
}
const settle = () => new Promise((r) => setImmediate(r));
function deferred() { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; }

const PARTS = ['txt', 'newMoveId', 'moveFingerprint', 'moveOf_', 'submitMove', 'sendMoves', 'readPending', 'writePending', 'addPending',
  'dropPending', 'loadDetailPrices', 'loadDetailMoves'].map(grabFn);
const ITEMS = { it_a: { id: 'it_a', name: '見本品A' }, it_b: { id: 'it_b', name: '見本品B' } };

function makeEl(v) { return { value: v, disabled: false, hidden: false, className: '', textContent: '', kids: [], focus() {}, appendChild(x) { this.kids.push(x); } }; }
function makeSandbox() {
  const els = {
    mvItem: makeEl('it_a'), mvDate: makeEl('2026-10-01'), mvNote: makeEl(''), mvQty: makeEl('40'), mvUnit: makeEl('0'),
    mvCost: makeEl(''), mvResident: makeEl('shared'), mvResidentNo: makeEl(''), mvDose: makeEl(''), mvTimes: makeEl(''),
    mvDays: makeEl(''), mvProfile: makeEl(''), mvSubmit: makeEl(''), mvErr: makeEl(''), mvState: makeEl(''),
    dtState: makeEl(''), dtMovesState: makeEl('')
  };
  const store = {}, calls = [], drawn = [];
  const noop = () => {};
  const sb = {
    sessionStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }
    },
    PENDING_KEY: 'spl_pending', MAX_MOVES: 200, NOTE_MAX: 200, RESIDENT_MANUAL: '__manual__',
    updatePendingLabel: noop, cfgReady: () => true, toast: noop,
    window: { crypto: { getRandomValues(buf) { for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256); return buf; } } },
    ST: { busy: false, role: 'office', item: 'it_a', detail: { prices: [], inputs: [], loaded: false }, screen: 'detail' },
    $: (id) => { if (!els[id]) throw new Error('架空の入力欄が無い: ' + id); return els[id]; },
    h: (tag, o) => ({ tag, text: o && o.text }),
    itemById: (id) => ITEMS[id] || null,
    currentType: () => sb.__type,
    SPL: () => ({ isYmd: (d) => /^\d{4}-\d{2}-\d{2}$/.test(d), today: () => '2026-11-01', convertQty: (o) => Number(o.qtyEntered),
      profileQtyAmount: () => null, prevMonth: (ym) => ym, monthRange: (ym) => ({ from: ym + '-01', to: ym + '-28' }) }),
    isClosed: () => false, ymOf: (d) => d.slice(0, 7), isAdmin: () => false, isProfile: () => false,
    parseIntStrict: (v) => (/^\d+$/.test(String(v)) ? Number(v) : null), parseDec1: () => null,
    minIdxOf: () => 0, unitsOf: () => [], adjSign: () => 1, residentIdForMove: () => sb.__rid || '',
    willGoNegative: () => false, showMoveErr: noop,
    setState: (id, kind, title, body) => { const b = els[id]; if (!b) return; b.className = 'state' + (kind ? ' ' + kind : ''); b.kids = [title, body]; b.hidden = !kind && !title && !body; },
    mergeStock: noop, refreshStockAfterDup: () => Promise.resolve(false), reportMoveResults: noop, renderList: noop, renderStock: noop,
    syncResidentNo: noop, renderPreview: noop, askRepriceAfterIn: noop,  rollMoveDate_: noop, autoDay_: '2026-11-01',
    renderPriceHistory: (it) => drawn.push(['prices', it.id]), renderDetailMoves: (it, mv) => drawn.push(['moves', it.id, mv.length]),
    errText: () => '応答がないため中断しました', errHint: () => '',
    apiPost: (action, body) => { const d = deferred(); calls.push({ action, body: JSON.parse(JSON.stringify(body)), d }); return d.p; }
  };
  sb.__type = 'out';
  vm.createContext(sb);
  vm.runInContext(PARTS.join('\n'), sb);
  const texts = (id) => els[id].kids.map((k) => (k && typeof k === 'object' ? k.text : k)).join(' / ');
  return {
    sb, els, calls, drawn, texts,
    pending() { return JSON.parse(store.spl_pending || '[]').map((m) => m.id); },
    async press(answer) {
      sb.submitMove();
      const c = calls[calls.length - 1];
      if (answer === 'fail') { const e = new Error('timeout'); e.userMsg = '応答がないため中断しました'; c.d.rej(e); }
      else c.d.res({ ok: true, results: answer || c.body.moves.map((m) => ({ id: m.id, status: 'applied' })) });
      await settle(); await settle();
      return c;
    }
  };
}
const NOTE = /前の出庫は送り直しません。入出庫の一覧に無ければ入れ直してください/;

(async () => {
  process.stdout.write('\n■ 3 直して入れ直した出庫\n');
  {
    const x = makeSandbox();
    const c1 = await x.press('fail');
    const id1 = c1.body.moves[0].id;
    t('3a 送れなかった出庫は送信待ちに控える（前提）', x.pending().join() === id1, x.pending());
    x.els.mvQty.value = '30';
    const c2 = await x.press();
    const id2 = c2.body.moves[0].id;
    t('3b 中身を直したら新しい番号で送る（前提）', id2 !== id1);
    t('3c 前の出庫は送信待ちから外れる（次に開いた時に送らない）', x.pending().length === 0, x.pending());
    t('3d 成功の後も「前の出庫は送り直しません」の知らせが残る', NOTE.test(x.texts('mvState')), x.texts('mvState'));
  }
  {
    const x = makeSandbox();
    await x.press('fail');
    x.els.mvQty.value = '30';
    const c2 = await x.press('fail');
    t('3e 直した出庫も送れなかった時は、直した出庫だけを送信待ちに残す', x.pending().join() === c2.body.moves[0].id, x.pending());
    t('3f 失敗の知らせの後にも前の出庫の知らせが残る', NOTE.test(x.texts('mvState')) && /記録できませんでした/.test(x.texts('mvState')), x.texts('mvState'));
  }
  {
    const x = makeSandbox();
    const c1 = await x.press('fail');
    await x.press();
    t('3g 同じ中身の押し直しは同じ番号で、知らせは出さない', x.calls[1].body.moves[0].id === c1.body.moves[0].id && !NOTE.test(x.texts('mvState')) && x.pending().length === 0);
  }
  {
    const x = makeSandbox();
    x.sb.__type = 'in';
    await x.press('fail');
    x.els.mvQty.value = '30';
    await x.press();
    t('3h 入庫は送信待ちに無いので、前の出庫の知らせは出さない', !NOTE.test(x.texts('mvState')), x.texts('mvState'));
  }

  {
    const x = makeSandbox();
    const c1 = await x.press('fail');
    x.els.mvItem.value = 'it_b';                         /* 別の品目の出庫を入れた */
    const c2 = await x.press();
    t('3i 別の品目の出庫を入れても、前の品目の出庫は送信待ちに残す', x.pending().join() === c1.body.moves[0].id && c2.body.moves[0].id !== c1.body.moves[0].id, x.pending());
    t('3j 別の品目の時は前の出庫の知らせ（どの言い方でも）を出さない', !/前の出庫/.test(x.texts('mvState')), x.texts('mvState'));
  }
  {
    const x = makeSandbox();
    x.sb.__rid = '101';
    const c1 = await x.press('fail');
    x.sb.__rid = '102';                                   /* 別の方の分を入れた */
    await x.press();
    t('3k 別の方の出庫を入れても、前の方の出庫は送信待ちに残す', x.pending().join() === c1.body.moves[0].id, x.pending());
  }
  {
    const x = makeSandbox();
    const c1 = await x.press('fail');
    x.els.mvItem.value = 'it_b';
    const c2 = await x.press('fail');
    t('3l 通信が切れたまま別の品目を続けて入れると、両方とも送信待ちに残す', x.pending().sort().join() === [c1.body.moves[0].id, c2.body.moves[0].id].sort().join(), x.pending());
  }

  process.stdout.write('\n■ 4 遅れて届いた品目の応答\n');
  {
    const x = makeSandbox();
    x.sb.loadDetailPrices();
    x.sb.ST.item = 'it_b'; x.sb.ST.detail = { prices: [], inputs: [], loaded: false };
    x.calls[0].d.res({ prices: [{ id: 'p1' }], inputs: [] });
    await settle(); await settle();
    t('4a A の価格の履歴は B の詳細に入れない・描かない', x.sb.ST.detail.prices.length === 0 && x.sb.ST.detail.loaded === false && x.drawn.length === 0, [x.sb.ST.detail, x.drawn]);
  }
  {
    const x = makeSandbox();
    x.sb.loadDetailPrices();
    x.sb.ST.item = 'it_b'; x.sb.ST.detail = { prices: [], inputs: [], loaded: false };
    x.calls[0].d.rej(new Error('x'));
    await settle(); await settle();
    t('4b A の失敗は B の詳細に出さない', x.els.dtState.kids.join('').indexOf('読み込めませんでした') < 0, x.els.dtState.kids);
  }
  {
    const x = makeSandbox();
    x.sb.loadDetailMoves();
    x.sb.ST.item = 'it_b'; x.sb.ST.detail = { prices: [], inputs: [], loaded: false };
    x.calls[0].d.res({ moves: [{ id: 'm1', itemId: 'it_a' }] });
    await settle(); await settle();
    t('4c A の入出庫は B の詳細に描かない', x.drawn.length === 0, x.drawn);
  }
  {
    const x = makeSandbox();
    x.sb.loadDetailMoves();
    x.sb.ST.item = 'it_b'; x.sb.ST.detail = {};
    x.sb.ST.item = 'it_a'; x.sb.ST.detail = { prices: [], inputs: [], loaded: false };   /* A→B→A と開き直した */
    x.calls[0].d.res({ moves: [{ id: 'm1', itemId: 'it_a' }] });
    await settle(); await settle();
    t('4d 開き直す前の A の応答も捨てる（開き直した A の読み込みを待つ）', x.drawn.length === 0, x.drawn);
  }
  {
    const x = makeSandbox();
    x.sb.loadDetailPrices(); x.sb.loadDetailMoves();
    x.calls[0].d.res({ prices: [{ id: 'p1' }], inputs: [] });
    x.calls[1].d.res({ moves: [{ id: 'm1', itemId: 'it_a' }] });
    await settle(); await settle();
    t('4e 今の品目の応答は今までどおり描く', x.sb.ST.detail.loaded === true && x.drawn.length === 2, x.drawn);
  }

  process.stdout.write('\n■ 5 断られた出庫の入力\n');
  {
    const x = makeSandbox();
    await x.press([{ id: 'x', status: 'rejected', reason: 'closed' }]);
    t('5a 断られた出庫がある時は数量と提供先を残す', x.els.mvQty.value === '40' && x.els.mvResident.value === 'shared', [x.els.mvQty.value, x.els.mvResident.value]);
  }
  {
    const x = makeSandbox();
    await x.press();
    t('5b 全部入った時は今までどおり空にする', x.els.mvQty.value === '' && x.els.mvResident.value === '');
  }
  {
    const x = makeSandbox();
    const c = await x.press('fail');
    x.calls.length = 0;
    x.sb.submitMove();
    x.calls[0].d.res({ ok: true, results: [{ id: c.body.moves[0].id, status: 'existing' }] });
    await settle(); await settle();
    t('5c すでに登録済みの時も空にする', x.els.mvQty.value === '');
  }

  process.stdout.write('\n' + (ng ? '✗' : '✓') + ' 消耗品管理の遅れた応答: 成功 ' + ok + '件／失敗 ' + ng + '件\n');
  process.exit(ng ? 1 : 0);
})().catch((e) => { process.stdout.write('✗ 試験が途中で止まりました: ' + (e && e.stack || e) + '\n'); process.exit(1); });
