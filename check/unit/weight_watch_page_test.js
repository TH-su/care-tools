/* weight_watch_page_test.js — 体重管理の「見張り」の画面の受け渡しと、受診連絡の受け取り（2026-12-18 本人指示）
 * 画面のソースから関数を切り出して動かす（写経しない）。氏名・記録はすべて架空。
 *   A 体重管理（weight-record.html）
 *     A1 現場の端末では箱を空にし、控え wr_watch_due を書かない・申し送りを読まない
 *     A2 控えは事務所・管理者のログインの時だけ、人数と日付だけ（氏名・番号を入れない）
 *     A3 渡す時の URL は番号と「体重管理から」の印だけ・渡す中身に氏名が無い
 *     A4 受け取れますの知らせには、開いた相手・同じサイトだけに1回だけ答える
 *     A5 入居者マスタと紐づいていない方は渡さない
 *     A6 申し送りの読み取りは GAS と同じ形（text/plain・redirect follow・POST）で送る
 *   B 受診連絡（hospital-visit.html）
 *     B1 体重管理から開いた時だけ、開いた元へ1回だけ知らせる
 *     B2 同じサイト・開いた元・手紙あて・開いている方の番号の答えだけを受け取り、文はこの画面で組み直す
 *     B3 ［本文の終わりに入れる］は本文を消さずに終わりに足す・同じ文は2回入れない・8000字を超えるなら入れない
 *     B4 下書きの箱は esc を通す
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const W = fs.readFileSync(path.join(ROOT, 'weight-record.html'), 'utf8');
const H = fs.readFileSync(path.join(ROOT, 'hospital-visit.html'), 'utf8');
const WW = require(path.join(ROOT, 'weight-watch-calc.js'));

function scanBlock(src, from, open, close) {
  open = open || '{'; close = close || '}';
  let depth = 0, seen = false, q = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i], n = src[i + 1], p = src[i - 1];
    if (q) { if (c === q && p !== '\\') q = null; continue; }
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === open) { depth++; seen = true; }
    else if (c === close) { depth--; if (seen && depth === 0) return i; }
  }
  return -1;
}
function grabFn(src, name) {
  const m = new RegExp('\\n[ \\t]*function ' + name.replace(/\$/g, '\\$') + '\\(').exec(src);
  if (!m) throw new Error('関数が見つかりません: ' + name);
  const pe = scanBlock(src, m.index + m[0].length - 1, '(', ')');
  const end = pe < 0 ? -1 : scanBlock(src, pe);
  if (end < 0) throw new Error('関数の終わりが見つかりません: ' + name);
  return src.slice(m.index, end + 1);
}
function grabLine(src, re) { const m = re.exec(src); if (!m) throw new Error('見つかりません: ' + re); return m[0]; }

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); }
}
const settle = () => new Promise((r) => setImmediate(r));
const ORG = 'https://kakuu.example';

(async () => {
  /* ═══════════ A 体重管理 ═══════════ */
  console.log('— A. 体重管理の見張り（送る側） —');
  const mkW = (o) => {
    o = o || {};
    const store = new Map(), writes = [], opened = [], toasts = [], fetches = [];
    const els = {};
    const $ = (s) => (els[s] = els[s] || { innerHTML: '', hidden: false, style: {} });
    const ctx = {
      Promise, JSON, Object, Array, String, Number, Math, Date, RegExp, Error, isFinite, encodeURIComponent,
      setTimeout() { return 0; }, clearTimeout() {},
      localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { writes.push([k, String(v)]); store.set(k, String(v)); }, removeItem() {} },
      $, toast: (m) => toasts.push(String(m)),
      location: { origin: ORG },
      fetch: (u, opt) => { fetches.push({ u, opt }); return Promise.resolve({ text: () => Promise.resolve(JSON.stringify({ meals: [] })) }); },
      wrIsField: () => o.field === true, wrHasSession_: () => o.session !== false,
      wrAuthLoad_: () => Promise.resolve(),
      SUAuth: { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: o.role || 'office' }) },
      WeightWatchCalc: WW,
      listMonth: '2026-10', listFilter: 'watch', listSearch: '',
      dNow: () => '2026-10-20', ymNow: () => '2026-10', ymPrev: (ym, k) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 - k, 1)); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2); },
      isDischarged: (r) => !!r.dischargedOn, isWeightTarget: () => true,
      wrWeightOk: (r) => !!r && typeof r.weight === 'number',
      wrHasMid: (r) => !!(r && r.masterId),
      bmiOf: (w, h) => (h ? w / ((h / 100) * (h / 100)) : null),
      getRecord: (rid, ym) => (o.recs || {})[rid + '|' + ym] || null,
      analyze: (rid, ym) => (o.an || {})[rid + '|' + ym] || null,
      residentById: (id) => (o.residents || []).find((r) => r.id === id) || null,
      DB: { residents: o.residents || [] }
    };
    ctx.window = { WeightWatchCalc: WW, SUAuth: ctx.SUAuth, SUDevCfg: o.devcfg ? { get: () => o.devcfg } : undefined,
      SUFacility: o.fac || undefined,
      open: (u, n) => { opened.push({ u, n }); return o.noWin ? null : (o.win || { postMessage() {} }); } };
    if (o.fac) ctx.SUFacility = o.fac;
    if (o.devcfg) ctx.SUDevCfg = ctx.window.SUDevCfg;
    vm.createContext(ctx);
    const code = [
      grabLine(W, /const WW_DUE_KEY = '[^']*';/), grabLine(W, /let wwMeal = \{[^\n]*\};/), grabLine(W, /let wwHands = \[\];/), (o.unsynced ? 'let wwSynced = false;' : 'let wwSynced = true;'), grabLine(W, /let wwDueLast = '';/),
      ...['wwOn_', 'wwTh_', 'wwOf_', 'wwActive_', 'wwHits_', 'wwSaveDue_', 'wwHandTo_', 'wwOnMsg_', 'wwMoushiCfg_', 'wwGasRead_', 'wwAfterList_'].map((n) => grabFn(W, n)),
      'function wwRender_(){ globalThis.__rendered = (globalThis.__rendered||0)+1; }', 'function wwMealEnsure_(){ globalThis.__meal = (globalThis.__meal||0)+1; }'
    ].join('\n');
    vm.runInContext(code, ctx);
    return { ctx, store, writes, opened, toasts, fetches, els };
  };
  const R1 = { id: 'w1', masterId: '901', name: '架空 一郎', room: '101', heightCm: 150 };
  const R2 = { id: 'w2', name: '架空 二郎', room: '102', heightCm: 150 };
  const base = {
    residents: [R1, R2],
    recs: { 'w1|2026-10': { weight: 40 }, 'w2|2026-10': { weight: 40 } },
    an: { 'w1|2026-10': { pct1: -6, pct3: -8, pct6: -9 }, 'w2|2026-10': { pct1: -6, pct3: null, pct6: null } }
  };

  /* A1 */
  const F = mkW(Object.assign({ field: true }, base));
  F.ctx.wwAfterList_(base.residents, true);
  await settle(); await settle();
  t('A1 現場の端末では箱を空にし、控えを書かず、申し送りも読まない', F.writes.length === 0 && !F.ctx.__meal && !F.ctx.__rendered && F.els['#wwBox'] && F.els['#wwBox'].innerHTML === '', F.writes);

  /* A2 */
  const O = mkW(Object.assign({}, base));
  O.ctx.wwAfterList_(base.residents, true);
  for (let i = 0; i < 5; i++) await settle();
  const due = O.store.has('wr_watch_due') ? JSON.parse(O.store.get('wr_watch_due')) : null;
  t('A2 事務所のログインでは控えに人数と日付だけを書く（氏名・番号を入れない）', due && due.n === 2 && due.at === '2026-10-20' && Object.keys(due).sort().join(',') === 'at,n,v,ww' && !/架空|w1|901/.test(O.store.get('wr_watch_due')), due);
  O.ctx.wwAfterList_(base.residents, false);
  for (let i = 0; i < 5; i++) await settle();
  t('A2 同じ控えは書き直さない', O.writes.length === 1, O.writes.length);
  const FA = mkW(Object.assign({ role: 'field' }, base));
  FA.ctx.wwAfterList_(base.residents, false);
  for (let i = 0; i < 5; i++) await settle();
  const NS = mkW(Object.assign({ session: false }, base));
  NS.ctx.wwAfterList_(base.residents, false);
  for (let i = 0; i < 5; i++) await settle();
  t('A2 現場のアカウント・ログインしていない端末では控えを書かない', FA.writes.length === 0 && NS.writes.length === 0);
  const FAC0 = mkW(Object.assign({ fac: { ready: () => true, sectionKnown: () => false, section: () => null } }, base));
  FAC0.ctx.wwAfterList_(base.residents, false);
  for (let i = 0; i < 5; i++) await settle();
  t('A2 施設情報の控えが見張りの節を知らない間は数えない（目安を取り違えない）', FAC0.writes.length === 0);
  const FAC1 = mkW(Object.assign({ fac: { ready: () => true, sectionKnown: () => true, section: () => ({ loss1: 10, loss3: 50, loss6: 50, bmi: 10 }) } }, base));
  FAC1.ctx.wwAfterList_(base.residents, false);
  for (let i = 0; i < 5; i++) await settle();
  t('A2 施設情報の目安で数える（目安を上げると当たる方が減る）', FAC1.store.has('wr_watch_due') && JSON.parse(FAC1.store.get('wr_watch_due')).n === 0, FAC1.store.get('wr_watch_due'));

  /* A3・A4 */
  const posted = [];
  const WIN = { postMessage: (d, org) => posted.push({ d, org }) };
  const S = mkW(Object.assign({ win: WIN }, base));
  S.ctx.wwHandTo_('meeting', 'w1');
  const u = S.opened[0] && S.opened[0].u;
  t('A3 担当者会議を新しいタブで開き、URL は番号と「体重管理から」の印だけ', u === 'care-meeting.html?resident=901&from=weight', S.opened);
  S.ctx.wwOnMsg_({ origin: 'https://other.example', source: WIN, data: { type: 'su-ww-ready' } });
  S.ctx.wwOnMsg_({ origin: ORG, source: {}, data: { type: 'su-ww-ready' } });
  t('A4 ほかのサイト・開いた相手でない知らせには答えない', posted.length === 0);
  S.ctx.wwOnMsg_({ origin: ORG, source: WIN, data: { type: 'su-ww-ready' } });
  S.ctx.wwOnMsg_({ origin: ORG, source: WIN, data: { type: 'su-ww-ready' } });
  const sent = posted[0];
  t('A4 開いた相手・同じサイトへ1回だけ答える', posted.length === 1 && sent.org === ORG && sent.d.type === 'su-ww' && sent.d.kind === 'meeting', posted);
  t('A3 渡す中身は受け取る側の確かめ（payloadOf）を通り、氏名・居室を持たない', !!(sent && WW.payloadOf(sent.d.body)) && !/架空|101/.test(JSON.stringify(sent.d.body)) && sent.d.body.id === '901', sent && sent.d.body);
  S.ctx.wwHandTo_('letter', 'w1');
  t('A3 受診連絡も同じ形で開く', S.opened[1] && S.opened[1].u === 'hospital-visit.html?resident=901&from=weight', S.opened);
  t('A3 渡す中身・URL を端末に書かない', S.writes.length === 0, S.writes);

  /* A4b 続けて2つ押しても、先に開いたタブの分を消さない（反証レビュー 2026-12-18 中1） */
  const p2 = [];
  const WA = { postMessage: (d) => p2.push(['A', d.kind]) }, WB = { postMessage: (d) => p2.push(['B', d.kind]) };
  let nextWin = WA;
  const M2 = mkW(Object.assign({}, base)); M2.ctx.window.open = () => nextWin;
  M2.ctx.wwHandTo_('meeting', 'w1'); nextWin = WB; M2.ctx.wwHandTo_('letter', 'w1');
  M2.ctx.wwOnMsg_({ origin: ORG, source: WB, data: { type: 'su-ww-ready' } });
  M2.ctx.wwOnMsg_({ origin: ORG, source: WA, data: { type: 'su-ww-ready' } });
  M2.ctx.wwOnMsg_({ origin: ORG, source: WA, data: { type: 'su-ww-ready' } });
  t('A4 続けて開いた2つのタブの両方へ、それぞれ1回だけ渡す', JSON.stringify(p2) === JSON.stringify([['B', 'letter'], ['A', 'meeting']]), p2);
  /* A2b 同期の前は控えを書かない（中5） */
  const US = mkW(Object.assign({ unsynced: true }, base));
  US.ctx.wwAfterList_(base.residents, false);
  for (let i = 0; i < 5; i++) await settle();
  t('A2 サーバーから読めた後でないと控えを書かない（手元の古い控えで今日の人数を書かない）', US.writes.length === 0);

  /* A5 */
  const N = mkW(Object.assign({ win: WIN }, base));
  N.ctx.wwHandTo_('meeting', 'w2');
  t('A5 入居者マスタと紐づいていない方は渡さず知らせる', N.opened.length === 0 && N.toasts.some((m) => /紐づいていない/.test(m)), N.toasts);
  const NW = mkW(Object.assign({ noWin: true }, base));
  NW.ctx.wwHandTo_('meeting', 'w1');
  t('A5 新しいタブを開けない時は知らせ、渡す相手を残さない', NW.toasts.some((m) => /新しいタブを開けません/.test(m)) && vm.runInContext('wwHands.length', NW.ctx) === 0, NW.toasts);

  /* A6 */
  const G = mkW(Object.assign({ devcfg: { url: 'https://script.google.com/macros/s/kakuu/exec', token: 'tok-kakuu' } }, base));
  await G.ctx.wwGasRead_('2026-10-07', '2026-10-20');
  const f0 = G.fetches[0];
  t('A6 申し送りの読み取りは GAS と同じ形（POST・text/plain;charset=utf-8・redirect follow・本文に合言葉）', f0 && f0.opt.method === 'POST' && f0.opt.headers['Content-Type'] === 'text/plain;charset=utf-8' && f0.opt.redirect === 'follow' &&
    Object.keys(f0.opt.headers).length === 1 && JSON.parse(f0.opt.body).action === 'measures' && JSON.parse(f0.opt.body).token === 'tok-kakuu' && !/架空/.test(f0.opt.body), f0 && f0.opt);
  const NC = mkW(Object.assign({}, base));
  let ncErr = '';
  await NC.ctx.wwGasRead_('2026-10-07', '2026-10-20').catch((e) => { ncErr = e.message; });
  t('A6 接続先が無い端末では送らない', ncErr === 'NO_CFG' && NC.fetches.length === 0);

  /* ═══════════ B 受診連絡 ═══════════ */
  console.log('— B. 受診連絡の受け取り —');
  const mkH = (o) => {
    o = o || {};
    const posted = [], toasts = [], msgs = [], waits = [];
    const ta = { value: o.body || '', selectionStart: 0, selectionEnd: 0, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }, dispatchEvent() {}, focus() {} };
    const opener = o.noOpener ? null : { postMessage: (d, org) => posted.push({ d, org }) };
    const ctx = {
      Promise, JSON, Object, Array, String, Number, Math, Date, RegExp, Error, URLSearchParams, Event: function () {},
      setTimeout: (fn) => { waits.push(fn); return waits.length; }, clearTimeout: (n) => { if (n) waits[n - 1] = null; },
      location: { origin: ORG, search: o.search === undefined ? '?resident=901&from=weight' : o.search },
      window: { WeightWatchCalc: WW, opener, addEventListener() {} },
      WeightWatchCalc: WW, C: require(path.join(ROOT, 'hospital-visit-calc.js')),
      cur: { id: '901', name: '架空 一郎' }, draft: {},
      $: (id) => (id === 'f-letter_body' ? ta : null),
      toast: (m) => toasts.push(String(m)), setMsg: (id, m) => msgs.push(String(m)),
      readForm_() {}, setRtab_() {}, paintRight_() {}, paintState_() {}, note_() {}
    };
    vm.createContext(ctx);
    const code = [
      'var esc = C.esc;',
      grabLine(H, /var hvWwIn=null, hvWwAskAt=0, hvWwWait=0;/), "var rtab='paper', LS_R='hv_rtab';", 'function lsSet(k, v){ globalThis.__ls = [k, v]; }',
      ...['hvWwAsk_', 'hvWwWaitOff_', 'hvWwOnMsg_', 'hvWwHtml_', 'hvWwClick_', 'insertAt_'].map((n) => grabFn(H, n))
    ].join('\n');
    vm.runInContext(code, ctx);
    return { ctx, posted, toasts, msgs, ta, opener, waits };
  };
  const BODY = WW.payload({ id: '901', ym: '2026-10', loss1: 6, loss3: 8, loss6: 9, bmi: 17.8, kg: 40, meal: { state: 'ok', low: 2, rec: 9 }, mealDays: 14, th: WW.thresholdsOf(null) });
  const A = mkH();
  A.ctx.hvWwAsk_('901'); A.ctx.hvWwAsk_('901');
  t('B1 体重管理から開いた時だけ、開いた元へ同じサイトで1回だけ知らせる', A.posted.length === 1 && A.posted[0].d.type === 'su-ww-ready' && A.posted[0].org === ORG, A.posted);
  const NO = mkH({ search: '?resident=901' }); NO.ctx.hvWwAsk_('901');
  const NOP = mkH({ noOpener: true }); NOP.ctx.hvWwAsk_('901');
  const OTH = mkH(); OTH.ctx.hvWwAsk_('902');
  t('B1 印が無い・開いた元が無い・開いた方が違う時は知らせない', NO.posted.length === 0 && OTH.posted.length === 0 && NOP.ctx.hvWwAskAt === 0);
  A.ctx.hvWwOnMsg_({ origin: 'https://other.example', source: A.opener, data: { type: 'su-ww', kind: 'letter', body: BODY } });
  A.ctx.hvWwOnMsg_({ origin: ORG, source: {}, data: { type: 'su-ww', kind: 'letter', body: BODY } });
  A.ctx.hvWwOnMsg_({ origin: ORG, source: A.opener, data: { type: 'su-ww', kind: 'meeting', body: BODY } });
  t('B2 ほかのサイト・開いた元でない相手・会議あての答えは受け取らない', A.ctx.hvWwIn === null);
  A.ctx.hvWwOnMsg_({ origin: ORG, source: A.opener, data: { type: 'su-ww', kind: 'letter', body: BODY } });
  t('B2 受け取った候補は確かめ直して、手紙の文をこの画面で組む', A.ctx.hvWwIn && A.ctx.hvWwIn.text === WW.letterText(BODY) && !/架空/.test(A.ctx.hvWwIn.text), A.ctx.hvWwIn);
  A.ctx.hvWwOnMsg_({ origin: ORG, source: A.opener, data: { type: 'su-ww', kind: 'letter', body: Object.assign({}, BODY, { bmi: 11 }) } });
  t('B2 2回目の答えは受け取らない', A.ctx.hvWwIn.text === WW.letterText(BODY));
  const MM = mkH(); MM.ctx.hvWwAsk_('901');
  MM.ctx.hvWwOnMsg_({ origin: ORG, source: MM.opener, data: { type: 'su-ww', kind: 'letter', body: Object.assign({}, BODY, { id: '902' }) } });
  t('B2 開いている方と番号が違う候補は入れずに知らせる', MM.ctx.hvWwIn === null && MM.toasts.some((m) => /合わない/.test(m)));
  const BAD = mkH(); BAD.ctx.hvWwAsk_('901');
  BAD.ctx.hvWwOnMsg_({ origin: ORG, source: BAD.opener, data: { type: 'su-ww', kind: 'letter', body: { v: 1, id: '901', ym: '2026-10', name: '架空 一郎' } } });
  t('B2 形の違う候補（知らない項目）は受け取らない', BAD.ctx.hvWwIn === null);

  /* B2b 読み込みの途中に届いた時も手紙のタブで出す（中2）・届かなければ知らせる */
  const RT = mkH(); RT.ctx.draft = null; RT.ctx.hvWwAsk_('901');
  RT.ctx.hvWwOnMsg_({ origin: ORG, source: RT.opener, data: { type: 'su-ww', kind: 'letter', body: BODY } });
  t('B2 読み込みの途中に届いた時も、右のタブを手紙にしておく', vm.runInContext('rtab', RT.ctx) === 'letter' && RT.ctx.hvWwIn && RT.waits.filter(Boolean).length === 0);
  const NOW = mkH(); NOW.ctx.hvWwAsk_('901');
  NOW.waits.filter(Boolean).forEach((fn) => fn());
  t('B1 15秒たっても届かない時は「届きませんでした」と知らせる', NOW.toasts.some((m) => /届きませんでした/.test(m)), NOW.toasts);

  /* B3 */
  const I = mkH({ body: '本人の本文\n2行目' }); I.ctx.hvWwAsk_('901');
  I.ctx.hvWwOnMsg_({ origin: ORG, source: I.opener, data: { type: 'su-ww', kind: 'letter', body: BODY } });
  I.ctx.hvWwClick_('ww-ins');
  t('B3 本文を消さずに終わりに足す', I.ta.value === '本人の本文\n2行目\n\n' + WW.letterText(BODY), I.ta.value);
  I.ctx.hvWwClick_('ww-ins');
  t('B3 同じ文は2回入れない', I.ta.value.split(WW.letterText(BODY)).length === 2 && I.toasts.some((m) => /もう入っています/.test(m)));
  const L = mkH({ body: 'あ'.repeat(7990) }); L.ctx.hvWwAsk_('901');
  L.ctx.hvWwOnMsg_({ origin: ORG, source: L.opener, data: { type: 'su-ww', kind: 'letter', body: BODY } });
  L.ctx.hvWwClick_('ww-ins');
  t('B3 8000字を超えるなら入れずに知らせる', L.ta.value.length === 7990 && L.msgs.some((m) => /8000字/.test(m)));
  I.ctx.hvWwClick_('ww-drop');
  t('B3 ［入れずに閉じる］で候補を捨てる', I.ctx.hvWwIn === null && I.ctx.hvWwHtml_() === '');
  t('B3 ほかの操作は横取りしない', I.ctx.hvWwClick_('pick') === false);

  /* B4 */
  const X = mkH();
  X.ctx.hvWwIn = { id: '901', text: '<img src=x onerror=alert(1)>"\'&' };
  const hx = X.ctx.hvWwHtml_();
  t('B4 下書きの箱に危険な文字が来ても実行される形にならない（esc を通す）', hx.indexOf('<img') < 0 && hx.indexOf('&lt;img') >= 0, hx);
  X.ctx.cur = { id: '902' };
  t('B4 別の方を開いている時は箱を出さない', X.ctx.hvWwHtml_() === '');

  console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('✗ 試験そのものが止まりました: ' + (e && e.stack || e)); process.exit(1); });
