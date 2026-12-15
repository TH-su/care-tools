/* メニューの「見守り」の帯（su-medwatch-band.js・2026-12-15 本人指示）の試験
   実行: node check/unit/med_watch_band_test.js
   守ること: 現場の端末で、ログインの役割を現場・事務所・管理者と確かめられた時だけ med_watch_due を読む。現場なので姓だけ・薬の名前は出さない。
     「変わりなし」「気になる」の1押しで med_watch_mark(id, day, 'ok'|'concern')。送る間は2つとも押せない。失敗・kept・closed の文。
     気になるの後に申し送りの候補の文と［写す］。記録済みは畳む。遅れた答えは捨てる。用途・ログインが変わったら帯を空にする。端末に何も書かない。
   ★データはすべて架空（記号的な漢字の名前）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 500) : '')); } }
const tick = (n) => new Promise((r) => { let i = n || 8; const go = () => (--i <= 0 ? r() : setImmediate(go)); setImmediate(go); });

const SRC = read('su-medwatch-band.js');
const CALC = read('med-watch-table.js') + '\n' + read('med-watch-calc.js');   /* 表は別のファイル（2026-12-16 に分けた） */
const PATCH = read('patch-due-calc.js');

/* 小さな偽の DOM（帯の部品が使う所だけ） */
class E {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this._t = ''; this.className = ''; this.attrs = {}; this.hidden = false; this.disabled = false; this.ls = {}; this.value = ''; this.id = ''; this.type = ''; this.readOnly = false; this.rows = 0; this.selected = false; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  get firstChild() { return this.children[0] || null; }
  set textContent(v) { this.children = []; this._t = String(v); }
  get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(k, f) { (this.ls[k] = this.ls[k] || []).push(f); }
  click() { if (this.disabled) return; (this.ls.click || []).forEach((f) => f({ target: this })); }
  focus() {} select() { this.selected = true; }
  all() { const out = []; const go = (n) => { n.children.forEach((c) => { out.push(c); go(c); }); }; go(this); return out; }
  querySelector(sel) { const cls = sel.replace(/^\./, ''); return this.all().find((n) => n.className.split(' ').includes(cls)) || null; }
}

function harness(o) {
  o = o || {};
  const calls = [], winL = {}, docL = {};
  const store = Object.assign({ su_device_role: 'field' }, o.store || {});
  const band = new E('section'); band.hidden = true;
  const pend = [];   // 手で答える rpc（o.manual の時）
  const ctx = {
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { calls.push({ set: k }); store[k] = String(v); }, removeItem: (k) => { calls.push({ del: k }); delete store[k]; } },
    document: { readyState: 'complete', hidden: false, createElement: (tg) => new E(tg), getElementById: (id) => (id === 'mwBand' ? band : null), addEventListener: (k, f) => { (docL[k] = docL[k] || []).push(f); } },
    navigator: { clipboard: o.noClip ? undefined : { writeText: (s) => { calls.push({ clip: s }); return Promise.resolve(); } } },
    addEventListener: (k, f) => { (winL[k] = winL[k] || []).push(f); },
    Date, Promise, Math, JSON, Object, Array, String, Number
  };
  ctx.window = ctx;
  ctx.SUMenu = { hasLogin: () => o.login !== false, loadAuth: () => Promise.resolve() };
  ctx.SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: o.status || 'ok', role: o.role || 'field' }),
    client: () => ({ rpc: (name, args) => {
      calls.push({ rpc: name, args });
      if (o.manual) return new Promise((ok) => pend.push({ name, args, ok }));
      if (name === 'med_watch_due') return Promise.resolve(o.due || { data: DUE() });
      if (name === 'med_watch_mark') return Promise.resolve(typeof o.mark === 'function' ? o.mark(args) : (o.mark || { data: { ok: true, written: true, result: args.p_result } }));
      return Promise.resolve({ error: { code: 'x' } });
    } })
  };
  vm.createContext(ctx);
  vm.runInContext(PATCH, ctx);
  vm.runInContext(CALC, ctx);
  vm.runInContext(SRC, ctx);
  const text = () => band.textContent;
  const btns = () => band.all().filter((n) => n.tagName === 'BUTTON');
  const rowBtns = (i) => band.all().filter((n) => n.className === 'mw-row')[i].all().filter((n) => n.tagName === 'BUTTON' && n.getAttribute('data-mw'));
  return { ctx, calls, band, store, pend, winL, docL, text, btns, rowBtns, rpcs: () => calls.filter((c) => c.rpc) };
}
const DUE = (rows) => ({ ok: true, ver: 1, today: '2026-12-15', rows: rows || [
  { id: 11, rid: 'K001', name: '見本 甲', room: '101', day: 3, on: '2026-12-13', kinds: ['add'], points: ['ふらつき', '眠気', '転倒'], result: null,
    changes: { add: ['ゾルピデム錠5mg 1錠 寝る前'] } },   // 共通 DB は薬の行を返さない。返っても出さないことを確かめるための架空の余分
  { id: 12, rid: 'K002', name: '試験 乙', room: '102', day: 7, on: '2026-12-09', kinds: ['chg'], points: null, result: null }
] });

(async () => {
  say('■ 出さない場面');
  {
    const h = harness({ store: { su_device_role: 'office' } });
    await tick();
    t('現場でない端末では読まない・出さない', !h.rpcs().length && h.band.hidden === true);
  }
  {
    const h = harness({ login: false });
    await tick();
    t('ログインしていない端末では読まない・出さない', !h.rpcs().length && h.band.hidden === true);
  }
  {
    const h = harness({ status: 'none' });
    await tick();
    t('ログインを確かめられない時は読まない', !h.rpcs().length && h.band.hidden === true);
  }
  {
    const h = harness({ due: { error: { code: 'PGRST202' } } });
    await tick();
    t('口が無い（0222 の前）時は出さない（今と同じ見た目）', h.rpcs().some((c) => c.rpc === 'med_watch_due') && h.band.hidden === true && h.band.children.length === 0);
  }
  {
    const h = harness({ due: { data: { ok: true, ver: 2, today: '2026-12-15', rows: [] } } });
    await tick();
    t('形の違う答えは出さない', h.band.hidden === true);
  }
  {
    const h = harness({ due: { data: DUE([]) } });
    await tick();
    t('0件なら帯ごと出さない', h.band.hidden === true && h.band.children.length === 0);
  }

  say('■ 帯の中身');
  {
    const h = harness();
    await tick();
    const tx = h.text();
    t('現場・事務所・管理者の役割を確かめてから、引数なしで med_watch_due を読む', h.rpcs().length === 1 && h.rpcs()[0].rpc === 'med_watch_due' && h.rpcs()[0].args === undefined);
    t('帯を出す・一言「見る点に無い変化でも…」を出す', h.band.hidden === false && tx.includes('見る点に無い変化でも、気になったら『気になる』を押してください'));
    t('★姓だけ（名は出さない）・居室は出す', tx.includes('見本　薬の追加（12/13）から3日目') && tx.includes('試験　薬の量・飲み方の変更（12/9）から7日目') && !tx.includes('甲') && !tx.includes('乙') && tx.includes('居室 101'), tx);
    t('見る点（付く前は6つ全部・結果だけを言う）', tx.includes('見る点：ふらつき・眠気・転倒') && tx.includes('見る点：ふらつき・眠気・食欲・便通・血圧・転倒（6つ全部）') && !tx.includes('表で決める'));
    t('★薬の名前を出さない（答えに紛れていても）', !/ゾルピデム|錠/.test(tx), tx);
    const b0 = h.rowBtns(0);
    t('行ごとに「変わりなし」「気になる」の2つ', b0.length === 2 && b0[0].textContent === '変わりなし' && b0[1].textContent === '気になる');
  }
  {
    const h = harness({ role: 'admin' });
    await tick();
    t('現場の端末の管理者のアカウントにも出す', h.band.hidden === false);
  }

  say('■ 1押し');
  {
    const h = harness({ manual: true });
    await tick();
    h.pend.shift().ok({ data: DUE() }); await tick();
    h.rowBtns(0)[0].click(); await tick(2);
    const m = h.pend.find((p) => p.name === 'med_watch_mark');
    t('「変わりなし」は (id, day, ok) で送る', m && JSON.stringify(m.args) === JSON.stringify({ p_id: 11, p_day: 3, p_result: 'ok' }), m && m.args);
    t('★送る間は2つとも押せない', h.rowBtns(0).length === 2 && h.rowBtns(0).every((b) => b.disabled === true) && h.text().includes('送っています'));
    h.rowBtns(0)[1].click(); await tick(2);
    t('送る間に押しても2回目を送らない', h.pend.filter((p) => p.name === 'med_watch_mark').length === 1);
    m.ok({ data: { ok: true, written: true, result: 'ok' } }); await tick();
    t('答えで行を「記録済み」にしてボタンを消す', h.text().includes('記録済み：変わりなし') && h.rowBtns(0).length === 0);
  }
  {
    const h = harness();
    await tick();
    h.rowBtns(1)[1].click(); await tick();
    const m = h.rpcs().find((c) => c.rpc === 'med_watch_mark');
    t('「気になる」は (id, day, concern) で送る', m && m.args.p_id === 12 && m.args.p_day === 7 && m.args.p_result === 'concern');
    const ta = h.band.all().find((n) => n.tagName === 'TEXTAREA');
    t('★気になるの後に、申し送りの候補の文（読むだけ）を出す', ta && ta.readOnly === true && ta.value.startsWith('102 試験さん：薬の量・飲み方の変更（12/9）から7日目の見守りで、気になることがありました') && !ta.value.includes('乙') && ta.rows === 5, ta && ta.value);
    const cp = h.btns().find((b) => b.textContent === '写す');
    cp.click(); await tick();
    t('［写す］でクリップボードへ写す', h.calls.some((c) => c.clip === ta.value) && h.text().includes('写しました'));
  }
  {
    const h = harness({ noClip: true });
    await tick();
    h.rowBtns(0)[1].click(); await tick();
    const ta = h.band.all().find((n) => n.tagName === 'TEXTAREA');
    h.btns().find((b) => b.textContent === '写す').click(); await tick();
    t('クリップボードが使えない時は文字を選んだ状態にする', ta.selected === true && h.text().includes('文字を選びました'));
  }
  {
    const h = harness({ mark: { error: { code: '08006' } } });
    await tick();
    h.rowBtns(0)[0].click(); await tick();
    t('★送れなかった時は「残せませんでした。通信を確かめてもう一度押してください」・押せる形に戻す', h.text().includes('残せませんでした。通信を確かめてもう一度押してください') && h.rowBtns(0).every((b) => b.disabled === false));
    t('★送信待ちを作らない（端末に何も書かない）', !h.calls.some((c) => c.set || c.del));
  }
  {
    const h = harness({ mark: { data: { ok: false, error: 'kept', result: 'concern' } } });
    await tick();
    h.rowBtns(0)[0].click(); await tick();
    t('kept は「ほかの端末で『気になる』が付いています（看護職が確かめます）」と候補の文', h.text().includes('ほかの端末で『気になる』が付いています（看護職が確かめます）') && h.band.all().some((n) => n.tagName === 'TEXTAREA'));
  }
  {
    const h = harness({ mark: { data: { ok: false, error: 'closed' } } });
    await tick();
    h.rowBtns(0)[1].click(); await tick();
    t('closed は「この日の見守りの時間を過ぎました」・ボタンを消す', h.text().includes('この日の見守りの時間を過ぎました') && h.rowBtns(0).length === 0);
  }

  say('■ 記録済み');
  {
    const rows = DUE().rows.map((r, i) => Object.assign({}, r, { result: i === 0 ? 'ok' : 'concern' }));
    const h = harness({ due: { data: DUE(rows) } });
    await tick();
    const d = h.band.all().find((n) => n.tagName === 'DETAILS');
    t('記録済みは畳んで「記録済み n件」', d && d.children[0].textContent === '記録済み 2件' && !h.band.all().some((n) => n.className === 'mw-list' && n.parentNode === h.band));
    t('もう「気になる」の行にも候補の文を出す（畳んだ中）', d && d.all().some((n) => n.tagName === 'TEXTAREA'));
  }

  say('■ 遅れた答え・用途とログインの変わり目');
  {
    const h = harness({ manual: true });
    await tick();
    h.pend.shift().ok({ data: DUE() }); await tick();
    h.ctx.SUMedWatchBand.run(); await tick();   // 5分ごとの読み直しを出した
    const old = h.pend.find((p) => p.name === 'med_watch_due');
    h.rowBtns(0)[0].click(); await tick();
    const m = h.pend.find((p) => p.name === 'med_watch_mark');
    m.ok({ data: { ok: true, written: true, result: 'ok' } }); await tick();
    old.ok({ data: DUE() }); await tick();   // 印より前に出した読み直しの答え（result:null）
    t('★印より前に出した読み直しの答えで、押した行をボタンに戻さない', h.text().includes('記録済み：変わりなし'));
    const dues = () => h.rpcs().filter((c) => c.rpc === 'med_watch_due').length;
    const n0 = dues();
    h.rowBtns(1)[0].click(); await tick();   // 2行目の印を送っている（答えはまだ）
    h.ctx.SUMedWatchBand.run(); await tick();
    t('★送っている間は読み直さない', h.pend.filter((p) => p.name === 'med_watch_mark').length === 2 && dues() === n0, [dues(), n0]);
  }
  {
    const h = harness();
    await tick();
    t('（前提）帯に姓が出ている', h.text().includes('見本'));
    h.store.su_device_role = 'office';
    (h.winL.storage || []).forEach((f) => f({ key: 'su_device_role' }));
    t('★用途が変わったら、その場で帯を空にして隠す', h.band.children.length === 0 && h.band.hidden === true);
    await tick();
    t('事務所の端末になったら読み直さない', h.band.hidden === true && h.rpcs().filter((c) => c.rpc === 'med_watch_due').length === 1);
  }
  {
    const h = harness();
    await tick();
    (h.winL.storage || []).forEach((f) => f({ key: 'sb-abcdef-auth-token' }));
    t('★ログインが変わったら、その場で帯を空にしてから読み直す', h.band.children.length === 0);
    await tick();
    t('読み直した答えで描き直す', h.band.hidden === false && h.rpcs().filter((c) => c.rpc === 'med_watch_due').length === 2);
  }

  say('■ 2026-12-15 の審査の直し');
  {
    /* (1) 一時の失敗は今の帯のまま・空にするのは権限が無い・口が無い時だけ */
    let ans = { data: DUE() };
    const h = harness({ due: undefined });
    h.ctx.SUAuth.client = () => ({ rpc: (name, args) => { h.calls.push({ rpc: name, args }); return name === 'med_watch_due' ? Promise.resolve(ans) : Promise.resolve({ data: { ok: true, written: true, result: args.p_result } }); } });
    h.ctx.SUMedWatchBand.run(); await tick();
    const before = h.text();
    for (const [name, a] of [['通信の失敗（コードなし）', { error: { message: 'Failed to fetch' } }], ['つながらない（08006）', { error: { code: '08006' } }],
      ['答えなし', null], ['形の違う答え', { data: { ok: true, ver: 2 } }]]) {
      ans = a; h.ctx.SUMedWatchBand.run(); await tick();
      t('★' + name + 'は今の帯のまま', h.band.hidden === false && h.text() === before);
    }
    ans = { error: { code: '42501' } }; h.ctx.SUMedWatchBand.run(); await tick();
    t('★権限が無い（42501）時は空にする', h.band.hidden === true && h.band.children.length === 0);
    ans = { data: DUE() }; h.ctx.SUMedWatchBand.run(); await tick();
    ans = { error: { code: 'PGRST202' } }; h.ctx.SUMedWatchBand.run(); await tick();
    t('★口が無い時は空にする', h.band.hidden === true);
    ans = { data: DUE() }; h.ctx.SUMedWatchBand.run(); await tick();
    ans = { data: { ok: false, error: 'denied' } }; h.ctx.SUMedWatchBand.run(); await tick();
    t('断りの答え（ok:false）は空にする', h.band.hidden === true);
  }
  {
    const h = harness({ status: 'error' });
    h.ctx.SUAuth.STATUS.ERROR = 'error';
    await tick();
    t('ログインを確かめられない（通信）時は出さないまま（読まない）', h.band.hidden === true && !h.rpcs().length);
  }
  {
    /* (2) 指紋が同じなら描き直さない・開け閉めは side に持つ */
    const rows = DUE().rows.map((r, i) => Object.assign({}, r, { result: i === 0 ? 'ok' : 'concern' }));
    const h = harness({ due: { data: DUE(rows) } });
    await tick();
    const ul = h.band.children[2];
    const d = h.band.all().find((n) => n.tagName === 'DETAILS');
    d.open = true; (d.ls.toggle || []).forEach((f) => f({}));
    h.ctx.SUMedWatchBand.run(); await tick();
    t('★行の指紋が同じなら描き直さない（同じ部品のまま）', h.band.children[2] === ul && h.band.all().find((n) => n.tagName === 'DETAILS') === d);
    h.ctx.SUMedWatchBand.run(); await tick();
    const rows2 = rows.map((r) => Object.assign({}, r));
    rows2[0].points = ['転倒'];
    h.ctx.SUAuth.client = () => ({ rpc: () => Promise.resolve({ data: DUE(rows2) }) });
    h.ctx.SUMedWatchBand.run(); await tick();
    const d2 = h.band.all().find((n) => n.tagName === 'DETAILS');
    t('★指紋が変われば描き直し、「記録済み」の開け閉めは引き継ぐ', d2 && d2 !== d && d2.open === true && h.text().includes('見る点：転倒'));
  }
  {
    /* (3)(4) 送り終えたら1回読み直す・通信でない断りの文・応答なしの文 */
    const h = harness({ mark: { data: { ok: false, error: 'notfound' } } });
    await tick();
    const n0 = h.rpcs().filter((c) => c.rpc === 'med_watch_due').length;
    h.rowBtns(0)[0].click(); await tick();
    t('★通信でない断り（notfound）は「この見守りは今は残せません。読み直します」', h.text().includes('この見守りは今は残せません。読み直します'));
    t('★送り終えたら1回読み直す', h.rpcs().filter((c) => c.rpc === 'med_watch_due').length === n0 + 1);
  }
  for (const [name, m] of [['badday', { data: { ok: false, error: 'badday' } }], ['42501', { error: { code: '42501', message: 'x' } }]]) {
    const h = harness({ mark: m });
    await tick();
    h.rowBtns(0)[1].click(); await tick();
    t('★' + name + ' も「この見守りは今は残せません。読み直します」', h.text().includes('この見守りは今は残せません。読み直します') && !h.text().includes('通信を確かめて'));
  }
  {
    const h = harness({ manual: true });
    let fire = null;
    h.ctx.setTimeout = (f) => { fire = f; return 1; };
    await tick();
    h.pend.shift().ok({ data: DUE() }); await tick();
    h.rowBtns(0)[0].click(); await tick();
    fire(); await tick();
    t('★応答なしは「届いたか確かめられませんでした。もう一度押してください（同じ印は二重になりません）」', h.text().includes('届いたか確かめられませんでした。もう一度押してください（同じ印は二重になりません）') &&
      h.rowBtns(0).every((b) => b.disabled === false));
  }
  {
    /* (5) ログアウト（メニューの 'out'）・「戻る」で戻った時 */
    const h = harness({ manual: true });
    await tick();
    h.pend.shift().ok({ data: DUE() }); await tick();
    t('（前提）帯が出ている', h.band.hidden === false);
    h.ctx.SUMedWatchBand.out();
    t('★out() ですぐ帯を空にする', h.band.hidden === true && h.band.children.length === 0);
    await tick();
    const p = h.pend.shift();
    t('ログインを確かめ直してから読む（確かめられるまで出さない）', p && p.name === 'med_watch_due' && h.band.hidden === true);
    (h.winL.pageshow || []).forEach((f) => f({ persisted: true }));
    t('★「戻る」で戻った時（persisted）もすぐ空にする', h.band.hidden === true);
    p.ok({ data: DUE() }); await tick();
    t('戻った後に出した読み直しより前の答えは当てない', h.band.hidden === true);
    h.pend.shift().ok({ data: DUE() }); await tick();
    t('確かめ直した答えで出す', h.band.hidden === false);
  }
  {
    /* (6) 未記録の行は3件まで・残りは「ほか n件」 */
    const many = [1, 2, 3, 4, 5].map((i) => ({ id: 30 + i, rid: 'K' + i, name: '見本' + i + ' 甲', room: '10' + i, day: 3, on: '2026-12-13', kinds: ['add'], points: ['転倒'], result: null }));
    many.push({ id: 40, rid: 'K9', name: '試験 乙', room: '201', day: 7, on: '2026-12-09', kinds: ['del'], points: ['血圧'], result: 'ok' });
    const h = harness({ due: { data: DUE(many) } });
    await tick();
    const top = h.band.children.find((n) => n.className === 'mw-list');
    const dets = h.band.all().filter((n) => n.tagName === 'DETAILS');
    t('★未記録の行は3件まで帯に出す', top && top.children.length === 3);
    t('★残りは「ほか 2件」にまとめ、記録済みは別に畳む', dets.length === 2 && dets[0].children[0].textContent === 'ほか 2件' && dets[0].all().filter((n) => n.className === 'mw-row').length === 2 &&
      dets[1].children[0].textContent === '記録済み 1件');
  }
  {
    /* index.html がメニューの 'out' で帯を空にする */
    const IX = read('index.html');
    t('★メニューが同期で out だった時に SUMedWatchBand.out() を呼ぶ', /kind === 'out'[^\n]*SUMedWatchBand\.out\(\)/.test(IX));
  }

  say('■ 置き方');
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  t('端末に保存しない・console・innerHTML を使わない', !/localStorage\.setItem|localStorage\.removeItem|sessionStorage|indexedDB/.test(code) && !/console\./.test(code) && !/innerHTML/.test(code));
  t('姓だけにする部品（PatchDue.labeler の現場の形）を使う', /PatchDue\.labeler\(names, true\)/.test(SRC));
  const IX = read('index.html');
  for (const f of ['med-watch-table.js', 'med-watch-calc.js', 'su-medwatch-band.js']) {
    const v = (new RegExp('src="' + f.replace('.', '\\.') + '\\?v=([^"]+)"').exec(IX) || [])[1];
    t('メニューが ' + f + ' を読み、先読みの版もそろえる', !!v && IX.indexOf('<link rel="preload" as="script" href="' + f + '?v=' + v + '">') >= 0);
  }
  t('帯の場所は今日やることの帯のすぐ下・メニューの組み立ての外', /<nav id="todayBand"[^\n]*<\/nav>\n<!--[^\n]*-->\n<section id="mwBand" class="mw" aria-labelledby="mwH" hidden><\/section>\n/.test(IX) && IX.indexOf('id="mwBand"') < IX.indexOf('<main id="menu">'));
  t('印刷しない・hidden は必ず隠す', /@media print \{ \.mw \{ display: none !important; \} \}/.test(IX) && /\.mw\[hidden\] \{ display: none !important; \}/.test(IX));
  t('押す所は 44px 以上・入力の字は 16px', /\.mw \.mw-btn \{ min-height: 44px;[^}]*font-size: 1rem;/.test(IX) && /\.mw \.mw-ho-t \{[^}]*font-size: 1rem;/.test(IX) && /\.mw \.mw-done summary \{ min-height: 44px;/.test(IX));
  const v1 = (/src="med-watch-calc\.js\?v=([^"]+)"/.exec(IX) || [])[1], v2 = (/src="med-watch-calc\.js\?v=([^"]+)"/.exec(read('resident-master.html')) || [])[1], v3 = (/src="med-watch-calc\.js\?v=([^"]+)"/.exec(read('hospital-visit.html')) || [])[1];
  t('med-watch-calc.js の版は3画面で同じ', v1 && v1 === v2 && v2 === v3, [v1, v2, v3]);
  /* 表は別のファイル（med-watch-table.js・2026-12-16 に分けた）。3画面とも表を計算のすぐ前に同じ版で読み、表が読めない時は計算の部品を作らない */
  {
    const vt = ['index.html', 'resident-master.html', 'hospital-visit.html'].map((p) => {
      const H = read(p), m = /<script src="med-watch-table\.js\?v=([^"]+)"><\/script>\n<script src="med-watch-calc\.js\?v=/.exec(H);
      return m ? m[1] : null;
    });
    t('3画面とも表を計算のすぐ前に読み、表の版は3画面で同じ', vt.every(Boolean) && vt[0] === vt[1] && vt[1] === vt[2], vt);
    const c0 = { console }; c0.window = c0; vm.createContext(c0); vm.runInContext(read('med-watch-calc.js'), c0);
    const c1 = { console }; c1.window = c1; vm.createContext(c1); vm.runInContext(read('med-watch-table.js') + '\n' + read('med-watch-calc.js'), c1);
    t('表が読めない時は計算の部品を作らない（例外を外に出さない）・読めた時は表の値をそのまま見せる', !c0.MedWatch && !!c1.MedWatch && c1.MedWatch.GROUPS === c1.MedWatchTable.GROUPS && c1.MedWatch.VERSION === c1.MedWatchTable.VERSION);
    const tcode = read('med-watch-table.js').replace(/\/\*[\s\S]*?\*\//g, '');
    t('表のファイルは関数・通信・端末への保存を持たない', !/function\s+[a-zA-Z]|fetch\(|localStorage|sessionStorage|XMLHttpRequest/.test(tcode.replace(/\(function \(root\)/, '')));
  }
  t('公開するファイルに入っている（.gitignore）', ['su-medwatch-band.js', 'med-watch-calc.js', 'med-watch-table.js'].every((f) => new RegExp('^!/' + f.replace('.', '\\.') + '$', 'm').test(read('.gitignore'))));

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
