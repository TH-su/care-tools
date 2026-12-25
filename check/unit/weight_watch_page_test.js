/* weight_watch_page_test.js — 体重管理の「見張り」の画面の受け渡しと、受診連絡の受け取り（2026-12-18 本人指示）
 * 画面のソースから関数を切り出して動かす（写経しない）。氏名・記録はすべて架空。
 *   A 体重管理（weight-record.html）
 *     A1 現場の端末では箱を空にし、控え wr_watch_due を書かない・申し送りを読まない
 *     A2 控えは事務所・管理者のログインの時だけ、人数と日付だけ（氏名・番号を入れない）
 *     A3 渡す時の URL は番号と「体重管理から」の印だけ・渡す中身に氏名が無い
 *     A4 受け取れますの知らせには、開いた相手・同じサイトだけに1回だけ答える
 *     A5 入居者マスタと紐づいていない方は渡さない
 *     A6 申し送りの読み取りは GAS と同じ形（text/plain・redirect follow・POST）で送る
 *     A7 手当ての記録（2026-12-22 本人指示）: 共通 DB へ送るのは番号・語・日付だけ・書けた時だけ「記録しました」・見るだけの端末・現場の端末では送らない
 *     A8 経過の欄と減り続けている方の箱・月ごとの表は esc を通り、控えに氏名を書かない・口が無い時は「まだ使えません」
 *     A9 減り続けている方の議題の候補に語・日付・％を足す（氏名は渡さない）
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
    const store = new Map(), writes = [], opened = [], toasts = [], fetches = [], rpcs = [];
    const els = {};
    const $ = (s) => (els[s] = els[s] || { innerHTML: '', hidden: false, style: {}, getAttribute() { return null; } });
    const ctx = {
      Promise, JSON, Object, Array, String, Number, Math, Date, RegExp, Error, isFinite, encodeURIComponent,
      setTimeout() { return 0; }, clearTimeout() {},
      localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { writes.push([k, String(v)]); store.set(k, String(v)); }, removeItem() {} },
      $, toast: (m) => toasts.push(String(m)),
      location: { origin: ORG },
      fetch: (u, opt) => { fetches.push({ u, opt }); return Promise.resolve({ text: () => Promise.resolve(JSON.stringify({ meals: [] })) }); },
      wrIsField: () => o.field === true, wrHasSession_: () => o.session !== false,
      wrAuthLoad_: () => Promise.resolve(),
      SUAuth: { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: o.role || 'office' }),
        client: () => ({ rpc: (fn, args) => { rpcs.push({ fn, args }); return Promise.resolve(o.rpc ? o.rpc(fn, args) : { error: { code: 'PGRST202' } }); } }) },
      WeightWatchCalc: WW, Set, Map,
      wrLoginDeny: () => { if (o.viewOnly) { toasts.push('見るだけ'); return true; } return false; },
      wrYmOk: (ym) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym)),
      getRecordsOf: (rid) => Object.keys(o.recs || {}).filter((k) => k.indexOf(rid + '|') === 0).map((k) => Object.assign({ yearMonth: k.split('|')[1] }, o.recs[k])),
      sortedResidents: () => o.residents || [], renderList: () => {},
      escapeHtml: (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
      ymFmt: (ym) => ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月', wrCmpNote: () => '',
      listMonth: o.listMonth || '2026-10', listFilter: 'watch', listSearch: '',
      dNow: () => o.today || '2026-10-20', ymNow: () => (o.today || '2026-10-20').slice(0, 7), ymPrev: (ym, k) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 - k, 1)); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2); },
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
      grabLine(W, /let wwAct = \{[^\n]*\};/), grabLine(W, /let wwActOpen = '';/), grabLine(W, /let wwActBusy = false;/), grabLine(W, /let wwMonOpen = false;/),
      ...['wwOn_', 'wwTh_', 'wwOf_', 'wwActive_', 'wwHits_', 'wwSaveDue_', 'wwHandTo_', 'wwOnMsg_', 'wwMoushiCfg_', 'wwGasRead_', 'wwAfterList_',
        'wwActRpc_', 'wwActEnsure_', 'wwWeights_', 'wwActsOf_', 'wwStateOf_', 'wwDownList_', 'wwSigned_', 'wwAfterTxt_', 'wwActCell_', 'wwActPut_', 'wwMonHtml_', 'wwPct_', 'wwMealCell_'].map((n) => grabFn(W, n)),
      (o.realRender ? grabFn(W, 'wwRender_') : 'function wwRender_(){ globalThis.__rendered = (globalThis.__rendered||0)+1; }'), 'function wwMealEnsure_(){ globalThis.__meal = (globalThis.__meal||0)+1; }'
    ].join('\n');
    vm.runInContext(code, ctx);
    return { ctx, store, writes, opened, toasts, fetches, els, rpcs };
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

  /* A7〜A9 手当てと経過（2026-12-22 本人指示） */
  console.log('— A7〜A9. 手当ての記録と経過 —');
  const XSS = '<img src=x onerror=alert(1)>';
  const P1 = { id: 'w1', masterId: '901', name: '架空 一郎' + XSS, room: '101', heightCm: 150 };
  const P3 = { id: 'w3', masterId: '903', name: '架空 三郎', room: '103', heightCm: 170 };
  const actBase = {
    today: '2026-10-20', residents: [P1, R2, P3], realRender: true,
    recs: { 'w1|2026-10': { weight: 38 }, 'w1|2026-09': { weight: 39 }, 'w1|2026-08': { weight: 40 }, 'w1|2026-07': { weight: 41 },
      'w2|2026-10': { weight: 40 }, 'w3|2026-10': { weight: 62 }, 'w3|2026-07': { weight: 60 } },
    an: { 'w1|2026-10': { pct1: -6, pct3: -8, pct6: -9 }, 'w2|2026-10': { pct1: -6, pct3: null, pct6: null }, 'w3|2026-10': { pct1: 0, pct3: 0, pct6: 0 } }
  };
  let dbRows = [{ id: '901', act: 'supplement', date: '2026-07-10' }, { id: '901', act: 'snack', date: '2026-07-10' }, { id: '903', act: 'mealform', date: '2026-07-05' }, { id: '999', act: 'watch', date: '2026-07-05' }, { id: '901', act: 'zzz', date: '2026-07-10' }];
  const okRpc = (fn, args) => {
    if (fn === 'ww_act_list') return { data: { ok: true, rows: dbRows } };
    if (fn === 'ww_act_put') { if (args.p_void) dbRows = dbRows.filter((x) => !(x.id === args.p_id && x.act === args.p_act && x.date === args.p_date)); else dbRows = dbRows.concat([{ id: args.p_id, act: args.p_act, date: args.p_date }]); return { data: { ok: true } }; }
    return { error: { code: 'PGRST202' } };
  };
  const AC = mkW(Object.assign({ rpc: okRpc }, actBase));
  AC.ctx.wwAfterList_(actBase.residents, true);
  for (let i = 0; i < 8; i++) await settle();
  const boxH = AC.els['#wwBox'].innerHTML;
  t('A8 手当ての記録を読むと、経過の欄に語・日付・1か月後と3か月後の体重の変化・「減り続けている」が出る',
    /7\/10/.test(boxH) && /栄養補助食品/.test(boxH) && /間食/.test(boxH) && /1か月後 40\.0kg（−2\.4%）/.test(boxH) && /3か月後 38\.0kg（−7\.3%）/.test(boxH) && /▼ 減り続けている（3か月後）/.test(boxH), boxH.slice(0, 900));
  t('A8 減り続けている方は箱の上に並び、担当者会議の議題へのボタンが付く', /class="ww-down"/.test(boxH) && /減り続けている方（1名）/.test(boxH) && /ww-down[\s\S]*data-ww-act="meeting" data-rid="w1"/.test(boxH));
  t('A8 目安から外れた方も、手当ての経過を見ている間は同じ表に出て「戻った」が出る（3か月後の月まで）', /架空 三郎/.test(boxH) && /今は目安から外れています/.test(boxH) && /▲ 戻った（3か月後）/.test(boxH));
  t('A8 氏名は esc を通る（そのままのタグを出さない）', boxH.indexOf(XSS) < 0 && boxH.indexOf('&lt;img src=x') >= 0);
  t('A8 入居者マスタと紐づいていない方は記録できないと出す', /入居者マスタと紐づいていないため記録できません/.test(boxH));
  t('A8 知らない語・名簿に無い番号の行は出さない', !/zzz/.test(boxH) && !/999/.test(boxH));
  const dueA = AC.store.has('wr_watch_due') ? JSON.parse(AC.store.get('wr_watch_due')) : null;
  t('A8 控えは人数と日付と減り続けている人数だけ（氏名・番号・語を書かない）', dueA && dueA.n === 2 && dueA.d === 1 && Object.keys(dueA).sort().join(',') === 'at,d,n,v,ww' && !/架空|901|supplement/.test(AC.store.get('wr_watch_due')), dueA);
  t('A8 手当ての記録は端末に書かない（書くのは札の控えだけ）', AC.writes.every((w) => w[0] === 'wr_watch_due'), AC.writes.map((w) => w[0]));
  vm.runInContext('wwMonOpen = true; wwRender_(sortedResidents(), wwTh_());', AC.ctx);
  const monH = AC.els['#wwBox'].innerHTML;
  t('A8 月ごとの表に見張りの人数と、その月に記録した手当ての経過ごとの人数が出る（7月＝手当て2人・戻った1人・減り続けている1人）',
    /<th scope="row">2026年7月<\/th><td>0人<\/td><td>2人<\/td><td>1人<\/td><td>0人<\/td><td class="ww-hit">▼ 1人<\/td><td>0人<\/td>/.test(monH) && /<th scope="row">2026年10月<\/th><td>2人<\/td><td>0人<\/td>/.test(monH) && (monH.match(/<th scope="row">/g) || []).length === 12, monH.slice(-1500));
  t('A8 月ごとの表に氏名を出さない', !/架空/.test(monH.slice(monH.indexOf('class="ww-mon"'))));

  t('A8 目安から外れた方の行には受診連絡の手紙へのボタンを出さず、減り続けていなければ議題へのボタンも出さない', !/data-ww-act="letter" data-rid="w3"/.test(boxH) && !/data-ww-act="meeting" data-rid="w3"/.test(boxH) && /data-ww-act="letter" data-rid="w1"/.test(boxH));
  const LD = mkW(Object.assign({ rpc: () => new Promise(() => {}) }, actBase));
  LD.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  t('A8 手当ての記録を読んでいる間は札の控えを書き換えない（減り続けている人数を落とさない）', !LD.store.has('wr_watch_due') && /読み込み中/.test(LD.els['#wwBox'].innerHTML));
  const PASTV = mkW(Object.assign({ rpc: okRpc, listMonth: '2026-09' }, actBase));
  PASTV.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  t('A8 過去の月を見ている時は、今の経過の枠と目安から外れた方の行を混ぜない', !/class="ww-down"/.test(PASTV.els['#wwBox'].innerHTML) && !/今は目安から外れています/.test(PASTV.els['#wwBox'].innerHTML));
  let rowsOld = [{ id: '901', act: 'snack', date: '2026-07-10' }, { id: '901', act: 'watch', date: '2026-10-12' }, { id: '901', act: 'watch', date: '2026-10-14' }, { id: '901', act: 'watch', date: '2026-10-16' }];
  const OLD = mkW(Object.assign({ rpc: (fn) => fn === 'ww_act_list' ? { data: { ok: true, rows: rowsOld } } : { error: { code: 'PGRST202' } } }, actBase));
  OLD.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  t('A8 新しい手当てが3日分より多くても、減り続けているのもとになった日の手当てを欄に出し、取り消せる', /class="ww-down"/.test(OLD.els['#wwBox'].innerHTML) && /data-ww-act="actvoid"[^>]*data-ad="2026-07-10"/.test(OLD.els['#wwBox'].innerHTML), OLD.els['#wwBox'].innerHTML.slice(0, 200));
  /* A9 渡す */
  const postedA = [], WINA = { postMessage: (d) => postedA.push(d) };
  AC.ctx.window.open = () => WINA;
  AC.ctx.wwHandTo_('meeting', 'w1');
  AC.ctx.wwOnMsg_({ origin: ORG, source: WINA, data: { type: 'su-ww-ready' } });
  const bodyA = postedA[0] && postedA[0].body;
  t('A9 減り続けている方の候補に手当ての語・日付・何か月後・％が付き、受け取る側の確かめを通る', bodyA && bodyA.act && bodyA.act.date === '2026-07-10' && bodyA.act.acts.join(',') === 'supplement,snack' && bodyA.act.at === 3 && bodyA.act.pct === -7.3 && !!WW.payloadOf(bodyA), bodyA);
  t('A9 議題の1行に手当てと経過が入り、氏名は入らない', /手当て（7\/10 栄養補助食品、間食）から3か月後も7\.3%減/.test(WW.agendaLine(bodyA)) && !/架空/.test(JSON.stringify(bodyA) + WW.agendaLine(bodyA)), WW.agendaLine(bodyA));
  AC.ctx.wwHandTo_('meeting', 'w3');
  AC.ctx.wwOnMsg_({ origin: ORG, source: WINA, data: { type: 'su-ww-ready' } });
  t('A9 戻った方の候補には手当てを付けない', postedA[1] && postedA[1].body && postedA[1].body.act === null, postedA[1]);

  /* A7 記録 */
  AC.rpcs.length = 0; AC.toasts.length = 0;
  AC.ctx.wwActPut_('w1', 'visit', '2026-10-19', false);
  for (let i = 0; i < 8; i++) await settle();
  const put = AC.rpcs.find((x) => x.fn === 'ww_act_put');
  t('A7 共通 DB へ送るのは番号・語・日付・取消の印だけ（氏名・居室・体重を送らない）', put && JSON.stringify(Object.keys(put.args).sort()) === '["p_act","p_date","p_id","p_void"]' && put.args.p_id === '901' && put.args.p_act === 'visit' && put.args.p_date === '2026-10-19' && put.args.p_void === false && !/架空|101/.test(JSON.stringify(put.args)), put);
  t('A7 書けた時に「記録しました」と出し、読み直す', AC.toasts.some((m) => /手当てを記録しました/.test(m)) && AC.rpcs.filter((x) => x.fn === 'ww_act_list').length === 1 && /10\/19/.test(AC.els['#wwBox'].innerHTML), AC.toasts);
  t('A7 新しい手当てを記録しただけでは、減り続けている方から外れない（新しい手当ての経過を待っていると出す）', /class="ww-down"/.test(AC.els['#wwBox'].innerHTML) && /10\/19の手当ての経過を待っています/.test(AC.els['#wwBox'].innerHTML));
  AC.rpcs.length = 0; AC.toasts.length = 0;
  AC.ctx.wwActPut_('w1', 'visit', '2026-10-19', true);
  for (let i = 0; i < 8; i++) await settle();
  t('A7 取り消しは取消の印を付けて送り、一覧から消える', AC.rpcs[0] && AC.rpcs[0].args.p_void === true && AC.toasts.some((m) => /取り消しました/.test(m)) && !/10\/19/.test(AC.els['#wwBox'].innerHTML) && /class="ww-down"/.test(AC.els['#wwBox'].innerHTML));
  AC.rpcs.length = 0; AC.toasts.length = 0;
  AC.ctx.wwActPut_('w1', 'other', '2026-10-19', false); AC.ctx.wwActPut_('w1', 'visit', '2026-10-21', false); AC.ctx.wwActPut_('w1', 'visit', '2026-02-30', false); AC.ctx.wwActPut_('w2', 'visit', '2026-10-19', false);
  for (let i = 0; i < 4; i++) await settle();
  t('A7 決まった語でない・今日より後の日・無い日・紐づいていない方は送らない', AC.rpcs.length === 0 && AC.toasts.length === 4, AC.toasts);
  const NG = mkW(Object.assign({ rpc: (fn) => (fn === 'ww_act_list' ? { data: { ok: true, rows: [] } } : { error: { code: '57014' } }) }, actBase));
  NG.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  NG.ctx.wwActPut_('w1', 'visit', '2026-10-19', false); for (let i = 0; i < 8; i++) await settle();
  t('A7 書けなかった時は「記録しました」と出さず、知らせる', !NG.toasts.some((m) => /記録しました/.test(m)) && NG.toasts.some((m) => /記録できませんでした/.test(m)), NG.toasts);
  const BD = mkW(Object.assign({ rpc: (fn) => (fn === 'ww_act_list' ? { data: { ok: true, rows: [] } } : { data: { ok: false, error: 'baddate' } }) }, actBase));
  BD.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  BD.ctx.wwActPut_('w1', 'visit', '2026-10-19', false); for (let i = 0; i < 8; i++) await settle();
  t('A7 口が断った時（日付）も「記録しました」と出さない', !BD.toasts.some((m) => /記録しました/.test(m)) && BD.toasts.some((m) => /日付を確かめてください/.test(m)), BD.toasts);
  const VO = mkW(Object.assign({ rpc: okRpc, viewOnly: true }, actBase));
  VO.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  VO.rpcs.length = 0; VO.ctx.wwActPut_('w1', 'visit', '2026-10-19', false); for (let i = 0; i < 4; i++) await settle();
  t('A7 見るだけの端末（ログインしていない）では送らない', VO.rpcs.length === 0 && VO.toasts.indexOf('見るだけ') >= 0);
  const FD = mkW(Object.assign({ rpc: okRpc, field: true }, actBase));
  FD.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  FD.ctx.wwActPut_('w1', 'visit', '2026-10-19', false); for (let i = 0; i < 4; i++) await settle();
  t('A7 現場の端末では手当てを読まない・送らない・箱を出さない', FD.rpcs.length === 0 && FD.els['#wwBox'].innerHTML === '' && FD.writes.length === 0, FD.rpcs);
  const NSs = mkW(Object.assign({ rpc: okRpc, session: false }, actBase));
  NSs.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  t('A7 ログインの控えが無い端末では手当てを読みに行かず、「ログインすると記録できます」と出す', NSs.rpcs.length === 0 && /ログインすると手当てを記録できます/.test(NSs.els['#wwBox'].innerHTML));
  const NOF = mkW(Object.assign({}, actBase));
  NOF.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  const noH = NOF.els['#wwBox'].innerHTML;
  t('A8 口がまだ無い時は「まだ使えません」と出し、見張りの一覧・渡すボタン・控え（減り続けている人数なし）は今までどおり', /手当ての記録はまだ使えません/.test(noH) && /data-ww-act="meeting"/.test(noH) && !/class="ww-down"/.test(noH) && Object.keys(JSON.parse(NOF.store.get('wr_watch_due'))).sort().join(',') === 'at,n,v,ww', noH.slice(0, 300));
  const DN = mkW(Object.assign({ rpc: () => ({ error: { code: '42501' } }) }, actBase));
  DN.ctx.wwAfterList_(actBase.residents, true); for (let i = 0; i < 8; i++) await settle();
  t('A8 権限で断られた時は「事務所・管理者としてログインすると」と出す', /事務所・管理者としてログインすると手当てを記録できます/.test(DN.els['#wwBox'].innerHTML));
  t('A7 押す所の属性に印刷の印（data-k）を使わない', !/data-ww-act="actvoid"[^>]*\sdata-k=/.test(boxH) && /data-ak="supplement"/.test(boxH));
  t('A7 取消・記録の入口は見るだけの守り（wrLoginDeny）を通る', /function wwActPut_\(rid, act, date, isVoid\)\{\s*if\(!wwOn_\(\)\) return;\s*if\(wwActBusy\)\{[^}]*return; \}\s*if\(wrLoginDeny\(\)\) return;/.test(W));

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
