/* 入居者マスタの「🪪 証の期限」（rm-lazy.js の入口・rm-ins.js の窓・本人依頼 2026-12-20）の試験
   実行: node check/unit/rm_ins_test.js
   守ること: 事務所の端末で事務所・管理者としてログインしている時だけ、数だけの口（res_ins_count）を聞いて入口を出す（口が無い時は静かに出さない）。
     現場の端末・ログインしていない・現場のアカウントでは呼ばない。端末の用途が変わった後（devGen）の答えは捨てる。
     保存の断り（conflict・baddate など）で「保存しました」と出さない。氏名は画面の中だけ（端末・RPC の引数・URL に出さない）。
     危険な文字の氏名はエスケープする。添付の口が無い時は写しの欄だけ使えなくし、期限の記録は使える。purge で窓の中身ごと捨てる。
   ★データはすべて架空（架空の氏名・架空の番号）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 600) : '')); } }
const tick = (n) => new Promise((r) => { let i = n || 30; const go = () => (--i <= 0 ? r() : setImmediate(go)); setImmediate(go); });

const BAD = '<img src=x onerror=alert(1)>';
const ROSTER = [{ id: 'R001', name: '架空 一郎', room: '101' }, { id: 'R002', name: '見本 花子', room: '102' }, { id: 'R003', name: BAD, room: '"><b>' }];
const listOf = (today, o) => Object.assign({ ok: true, ver: 1, today: today || '2026-12-20',
  people: [{ rid: 'R001', certEnd: '2026-12-19', copay: '1' }, { rid: 'R002', certEnd: '2027-01-10', copay: '2' }, { rid: 'R003', certEnd: '', copay: '' }],
  rows: [{ id: 1, rid: 'R001', kind: 'futan', validTo: '2027-07-31', checkedOn: '2026-08-01', rate: 1, sub: null, na: false, rev: 3 },
    { id: 2, rid: 'R002', kind: 'kaigo', validTo: null, checkedOn: '2026-11-01', rate: null, sub: null, na: false, rev: 1 }] }, o || {});

function harness(o) {
  o = o || {};
  const calls = [], notes = [], store = {}, sstore = {}, urls = [], listeners = {}, wl = {}, confirms = [], bconfirms = [], longs = [];
  const cls = (init) => { const s = new Set(init || []); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; };
  let bodyHtml = '', bodySets = 0, focused = '';
  const els = {
    insOpen: { id: 'insOpen', hidden: true, textContent: '', setAttribute() {}, removeAttribute() {}, focus() { focused = 'insOpen'; } },
    mIns: { id: 'mIns', classList: cls(), contains: () => true },
    mInsH: { focus() { focused = 'mInsH'; } },
    insBody: { get innerHTML() { return bodyHtml; }, set innerHTML(v) { bodyHtml = v; bodySets++; } },
    'sc-list': { classList: cls(['on']) }
  };
  /* 描き直さずに出し入れする印・7月の1行の置き場（本物の画面では innerHTML の中にある）。呼ばれた時に作って持つ */
  const STUB = /^(insDirty_|insJD_|insJRow_|insJSum$|insNotice$)/;
  const stubs = {};
  const getEl = (id) => els[id] || (STUB.test(id) ? (stubs[id] = stubs[id] || { id, hidden: true, innerHTML: '', className: '', value: '' }) : null);
  let nowMs = Date.parse('2026-12-20T03:00:00Z');
  class FakeDate extends Date { static now() { return nowMs; } }
  let listFail = false;
  const holds = {};   // 名前 → 答えを止める（resolve を返す）
  const hold = (n) => new Promise((r) => { holds[n] = r; });
  const head = { appendChild(s) { setImmediate(() => { const f = s.src.split('?')[0]; if (o.fail && o.fail.includes(f)) { s.onerror && s.onerror(); return; } try { vm.runInContext(read(f), ctx); s.onload && s.onload(); } catch (e) { calls.push({ loadErr: f, e: String(e) }); s.onerror && s.onerror(); } }); }, removeChild() {} };
  let listAns = o.list || listOf(o.today);
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date: FakeDate, isFinite, Error, Uint8Array, Blob, atob, btoa,
    FileReader: class { readAsDataURL(f) { setImmediate(() => { this.result = 'data:' + f.type + ';base64,QUJD'; this.onload && this.onload(); }); } },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    open: () => (o.win ? o.win() : null),
    setTimeout: (f, ms) => (ms && ms >= 1000 ? (longs.push(f), 0) : setTimeout(f, 0)), clearTimeout() {},   // 長い時計（時間切れ）は fireLong で鳴らす
    confirm: (m) => { bconfirms.push(m); return o.bconfirm !== false; },   // ブラウザの確かめの窓（「戻る」の時だけ使う）
    document: {
      getElementById: getEl, head,
      createElement: () => ({}),
      addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); },
      querySelector: () => null, activeElement: o.fromBtn ? els.insOpen : null, contains: () => true
    },
    navigator: {},
    localStorage: { get length() { return Object.keys(store).length; }, key: (i) => Object.keys(store)[i], getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    sessionStorage: { getItem: (k) => (k in sstore ? sstore[k] : null), setItem: (k, v) => { sstore[k] = String(v); }, removeItem: (k) => { delete sstore[k]; } },
    history: { pushState: (s, ti, u) => urls.push(u || ''), replaceState: (s, ti, u) => urls.push(u || '') },
    location: { href: 'https://example.invalid/resident-master.html', search: '' },
    addEventListener: (k, f) => { (wl[k] = wl[k] || []).push(f); },
    getDeviceRole: () => o.role || 'office', devGen: 0, roster: ROSTER,
    mcHasLogin_: () => o.login !== false,
    msAuthLoad_: () => Promise.resolve(),
    navEnter: () => calls.push({ nav: 'enter' }), navLeave: () => calls.push({ nav: 'leave' }), toast: (m) => calls.push({ toast: m }),
    SUErrors: { note: (a, b) => notes.push([a, String(b)]) },
    SUDialog: { confirm: (m) => { confirms.push(m); return o.confirmHold ? hold('confirm') : Promise.resolve(o.confirm !== false); }, busy: () => false }
  };
  ctx.window = ctx;
  if (o.login !== false) store['sb-abc-auth-token'] = '{}';
  if (o.role === 'field') store.su_device_role = 'field';
  ctx.SUAuth = {
    STATUS: { OK: 'ok', ERROR: 'error' },
    check: () => Promise.resolve({ status: 'ok', role: o.acct || 'office', email: 'jimu@example.invalid' }),
    client: () => ({
      rpc: (n, a) => {
        calls.push({ rpc: n, args: a });
        if (o.none && (n === 'res_ins_count' || n === 'res_ins_list')) return Promise.resolve({ error: { code: 'PGRST202' } });
        if (n === 'res_ins_count') return o.countHold ? hold('count') : Promise.resolve(o.countErr ? { error: { message: 'Failed to fetch' } } : { data: o.count || { ok: true, ver: 1, over: 1, d30: 2, d60: 0 } });
        if (n === 'res_ins_list') return o.listHold ? o.listHold() : Promise.resolve(listFail ? { error: { message: 'Failed to fetch' } } : { data: listAns });
        if (n === 'res_ins_put') return o.putHold ? hold('put') : Promise.resolve({ data: o.put ? o.put(a) : { ok: true, written: true, id: 9, rev: 2 } });
        if (n === 'res_ins_del') {
          if (o.noDel) return Promise.resolve({ error: { code: 'PGRST202' } });
          if (a && a.p_id === 0) return Promise.resolve({ data: { ok: false, error: 'notfound' } });
          if (o.delHold) return hold('del');
          return Promise.resolve({ data: o.del ? o.del(a) : { ok: true, deleted: true } });
        }
        if (n === 'doc_mode_get') return Promise.resolve({ data: Object.assign({ ok: true, tenant: '00000000-0000-4000-8000-000000000001', stf: { mode: 'shadow' }, adm: { mode: 'live' } }, o.resLive ? { res: { mode: 'live' } } : {}) });
        if (n === 'doc_list') return Promise.resolve({ data: { ok: true, files: { R001: [{ fid: 'dAAAAAAAAAAAA', name: '負担割合証_2026-12-20.pdf', kind: 'futan', title: '負担割合証', size: 10, mime: 'application/pdf', addedAt: '2026-12-20T01:00:00Z', by: '', key: 'x' }] } } });
        return Promise.resolve({ data: { ok: true } });
      },
      storage: { from: () => ({}) }
    })
  };
  vm.createContext(ctx);
  vm.runInContext(read('rm-lazy.js'), ctx);
  const fire = (kind, target) => {
    const tg = Object.assign({ id: '', attrs: {}, value: '', type: '' }, target);
    tg.hasAttribute = (k) => k in tg.attrs; tg.getAttribute = (k) => (k in tg.attrs ? tg.attrs[k] : null); tg.closest = () => tg;
    (listeners[kind] || []).forEach((f) => f({ type: kind, target: tg, key: target && target.key }));
  };
  const fireLong = () => { const fs = longs.splice(0); fs.forEach((f) => f()); };
  return { ctx, calls, els, notes, store, sstore, urls, confirms, bconfirms, fireLong, wl, fire, click: (tg) => fire('click', tg), setList: (l) => { listAns = l; }, rpcs: (n) => calls.filter((c) => c.rpc && (!n || c.rpc === n)),
    stubs, holds, bodySets: () => bodySets, focused: () => focused, setNow: (ms) => { nowMs = ms; }, setListFail: (v) => { listFail = v; } };
}
async function opened(o) {
  const h = harness(o);
  h.ctx.RmIns.gate(); await tick();
  h.click({ id: 'insOpen' }); await tick(60);
  return h;
}

(async () => {
  say('■ 入口（rm-lazy.js）');
  {
    const h = harness();
    h.ctx.RmIns.gate(); await tick();
    const c = h.rpcs('res_ins_count');
    t('事務所としてログイン: 数だけの口を引数なしで1回聞き、「🪪 証の期限（切れ1・30日2）」を出す', c.length === 1 && c[0].args === undefined && h.els.insOpen.hidden === false && h.els.insOpen.textContent === '🪪 証の期限（切れ1・30日2）', h.els.insOpen);
    t('計算の部品はまだ読まない（窓を開くまで）', !h.ctx.ResInsCalc && !h.ctx.SUDocLive);
  }
  {
    const h = harness({ count: { ok: true, over: 0, d30: 0, d60: 0 } });
    h.ctx.RmIns.gate(); await tick();
    t('口があれば 0件でも出す（負担割合証の確かめの入口）', h.els.insOpen.hidden === false && h.els.insOpen.textContent === '🪪 証の期限');
  }
  for (const [name, o] of [['現場の端末', { role: 'field' }], ['ログインしていない', { login: false }], ['現場のアカウント', { acct: 'field' }]]) {
    const h = harness(o);
    h.ctx.RmIns.gate(); await tick();
    t(name + 'では呼ばない・出さない', h.els.insOpen.hidden === true && h.rpcs('res_ins_count').length === 0);
  }
  {
    const h = harness({ none: true });
    h.ctx.RmIns.gate(); await tick();
    t('口が無い（PGRST202・0238 の前）時は入口を出さない（記録にも残さない）', h.els.insOpen.hidden === true && h.notes.length === 0);
  }
  {
    const h = harness({ count: { ok: true, over: '1', d30: 0, d60: 0 } });
    h.ctx.RmIns.gate(); await tick();
    t('形の崩れた答えでは出さない', h.els.insOpen.hidden === true);
  }
  {
    const h = harness();
    const R = h.ctx.RmLazy.insLabel, B = require(path.join(ROOT, 'res-ins-calc.js')).badgeText;
    const samples = [{ ok: true, over: 2, d30: 1, d60: 3 }, { ok: true, over: 0, d30: 4, d60: 0 }, { ok: true, over: 0, d30: 0, d60: 0 }, { ok: true, over: 5, d30: 0, d60: 1 }];
    t('入口の件数の数え方はメニューの札（ResInsCalc.badgeText）と同じ', samples.every((d) => { const b = B(d); return R(d) === '🪪 証の期限' + (b ? '（' + b.replace(/^証 /, '') + '）' : ''); }));
  }

  say('■ 窓（期限の近い順）');
  {
    const h = await opened();
    const H = h.els.insBody.innerHTML;
    t('押すと窓の部品を読み、在籍の一覧を読む（引数なし）', h.els.mIns.classList.contains('on') && h.rpcs('res_ins_list').length === 1 && !!h.ctx.ResInsCalc, h.calls.filter((c) => c.loadErr));
    t('★危険な文字の氏名・居室はエスケープして出す', !/<img|<b>/.test(H) && /&lt;img src=x onerror=alert\(1\)&gt;/.test(H) && /&quot;&gt;&lt;b&gt;/.test(H), H.slice(0, 400));
    t('期限の近い順: 切れ（架空 一郎の認定）が先頭・区分は文字でも出す', H.indexOf('架空 一郎') < H.indexOf('見本 花子') && /期限切れ<\/span> 1日超過/.test(H) && /30日以内/.test(H) && /未登録/.test(H));
    t('戻るの段を積む（navEnter）', h.calls.some((c) => c.nav === 'enter'));
  }
  {
    const h = await opened({ today: '2027-07-05', list: listOf('2027-07-05') });
    const H = h.els.insBody.innerHTML;
    t('7月は「負担割合証の確かめ（2027年8月から）」を先に出し、確かめ済みの数と請求の担当へ知らせる1行を出す',
      /aria-selected="true" data-ins-tab="july">負担割合証の確かめ（2027年8月から）/.test(H) && /確かめ済み 0／全 3/.test(H) && /負担割合証の切り替え（令和9年8月1日から）：割合が変わった方はいません/.test(H) && /id="insCopy"/.test(H), H.slice(0, 600));
  }
  {
    const h = await opened({ list: Object.assign(listOf(), { people: [] }) });
    t('在籍の方がいない時は「在籍の方がいません」', /在籍の方がいません/.test(h.els.insBody.innerHTML));
    const h2 = await opened({ listHold: () => Promise.resolve({ error: { message: 'Failed to fetch' } }) });
    t('読めない時は「読めませんでした」と出す（「読み直す」で読み直せる）', /読めませんでした。「読み直す」を押してください/.test(h2.els.insBody.innerHTML));
  }

  say('■ 端末の用途が変わった後・purge');
  {
    let release;
    const h = await opened({ listHold: () => new Promise((r) => { release = () => r({ data: listOf() }); }) });
    h.ctx.devGen++;
    release(); await tick();
    t('★devGen が変わった後に届いた一覧は捨てる（氏名を描かない）', !/架空|見本/.test(h.els.insBody.innerHTML));
  }
  {
    const h = await opened();
    h.ctx.RmIns.purge(); await tick();
    t('purge で窓を閉じ、中身（氏名）ごと消し、ボタンも隠す', !h.els.mIns.classList.contains('on') && h.els.insBody.innerHTML === '' && h.els.insOpen.hidden === true && h.confirms.length === 0);
  }

  say('■ 1人分の欄と保存');
  async function whoOpen(o) {
    const h = await opened(o);
    h.click({ attrs: { 'data-ins-who': 'R001' } }); await tick();
    return h;
  }
  {
    const h = await whoOpen();
    const H = h.els.insBody.innerHTML;
    t('氏名を押すと3つの証の欄と写しの欄が開く（認定の期限は読むだけ）', /介護保険の被保険者証<\/h4>/.test(H) && /負担割合証<\/h4>/.test(H) && /医療保険証・資格確認書<\/h4>/.test(H) && /入居者マスタの認定期間で直します/.test(H) && /証の写し/.test(H));
    t('★添付の口が無い（doc_mode_get に res が無い）時は「準備ができてから」と出し、ファイルの欄を出さない', /証の写しは、準備ができてから付けられます。/.test(H) && !/type="file"/.test(H), H.slice(H.indexOf('証の写し'), H.indexOf('証の写し') + 300));
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' }); await tick();
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    const p = h.rpcs('res_ins_put')[0];
    t('★添付の口が無くても、期限の記録（介護保険の被保険者証の確かめた日）は保存できる', p && p.args.p_resident === 'R001' && p.args.p_kind === 'kaigo' && p.args.p_checked === '2026-12-18' && p.args.p_valid_to === null && p.args.p_na === false && p.args.p_rev === null, p);
    t('保存できた時は「保存しました」', /保存しました。/.test(h.els.insBody.innerHTML));
  }
  {
    const h = await whoOpen({ put: () => ({ ok: true, written: false, id: 2, rev: 1 }) });
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-11-01', type: 'date' }); await tick();
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    const H = h.els.insBody.innerHTML;
    t('直すものが無い保存（written:false）は失敗にせず「変わっていません」と出す', /前と同じ内容なので、変わっていません。/.test(H) && !/保存できませんでした/.test(H) && h.notes.length === 0, H.slice(0, 200));
  }
  {
    const h = await opened({ today: '2027-07-05', list: listOf('2027-07-05') });
    h.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: 'na', type: 'select-one' });
    h.click({ attrs: { 'data-ins-jsave': 'R002' } }); await tick();
    const p = h.rpcs('res_ins_put')[0];
    t('負担割合証の確かめで対象外を選ぶと、割合は null で送る（割合を付けると共通 DB が badrow で断る）', p && p.args.p_kind === 'futan' && p.args.p_na === true && p.args.p_rate === null && p.args.p_valid_to === '2028-07-31', p);
  }
  {
    const h = await whoOpen({ put: () => ({ ok: false, error: 'conflict', row: null }) });
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '2', type: 'select-one' });
    h.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'futan' } }); await tick(60);
    const H = h.els.insBody.innerHTML, p = h.rpcs('res_ins_put')[0];
    t('負担割合証の保存は今の期（7/31）と版（rev）を添える', p && p.args.p_kind === 'futan' && p.args.p_valid_to === '2027-07-31' && p.args.p_rate === 2 && p.args.p_rev === 3, p);
    t('★conflict（row が null でも）: 「保存しました」と出さず「ほかの人が先に直しました。読み直します」と出して読み直す', !/保存しました/.test(H) && /ほかの人が先に直しました。読み直します。/.test(H) && h.rpcs('res_ins_list').length === 2);
    t('★読み直しても、ほかの証（医療）の保存していない入力は残す', /id="insIV" data-ins-f="iryo.validTo" value="2027-03-31"/.test(H), H.slice(H.indexOf('insIV') - 20, H.indexOf('insIV') + 120));
  }
  {
    const h = await whoOpen({ put: () => ({ ok: false, error: 'baddate' }) });
    h.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'iryo' } }); await tick();
    const H = h.els.insBody.innerHTML;
    t('★baddate: 「保存しました」と出さず理由を出し、欄の値を残す', !/保存しました/.test(H) && /日付が正しくありません/.test(H) && /value="2027-03-31"/.test(H));
  }
  {
    const h = await whoOpen();
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-25', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    t('確かめた日が今日より後なら送らずに止める', h.rpcs('res_ins_put').length === 0 && /今日までの日/.test(h.els.insBody.innerHTML));
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '', type: 'select-one' });
    h.click({ attrs: { 'data-ins-save': 'futan' } }); await tick();
    t('負担割合証は割合か対象外が無いと送らない', h.rpcs('res_ins_put').length === 0 && /1割・2割・3割/.test(h.els.insBody.innerHTML));
  }
  {
    const h = await whoOpen({ confirm: false });
    h.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    h.click({ id: 'insClose' }); await tick();
    t('★保存していない入力がある時は閉じる前に確かめ、やめたら開いたまま', h.confirms.length === 1 && h.els.mIns.classList.contains('on'));
    h.ctx.RmIns.purge();
  }

  say('■ 証の写し（添付の口がある時）');
  {
    const h = await whoOpen({ resLive: true });
    const H = h.els.insBody.innerHTML;
    t('その方の写しの一覧（開く・消す）とファイルの欄を出す', /data-ins-dopen="dAAAAAAAAAAAA"/.test(H) && /data-ins-ddel="dAAAAAAAAAAAA"/.test(H) && /type="file"/.test(H) && /accept="application\/pdf,image\/jpeg,image\/png"/.test(H));
    const dl = h.rpcs('doc_list')[0];
    t('一覧は持ち主（番号）で聞く（氏名を送らない）', dl && dl.args.p_kind === 'res' && dl.args.p_owner === 'R001');
  }

  say('■ 氏名を外へ出さない');
  {
    const h = await whoOpen({ resLive: true });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    h.click({ attrs: { 'data-ins-tab': 'july' } }); await tick();
    const all = JSON.stringify(h.calls.filter((c) => c.rpc)) + JSON.stringify(h.store) + JSON.stringify(h.sstore) + JSON.stringify(h.urls) + JSON.stringify(h.notes);
    t('★氏名が RPC の引数・localStorage・sessionStorage・URL・記録に出ない', !/架空|見本|onerror/.test(all), all.slice(0, 300));
    t('端末に何も書かない（ログインの控えだけ）', JSON.stringify(Object.keys(h.store)) === '["sb-abc-auth-token"]' && Object.keys(h.sstore).length === 0);
  }

  say('■ 検品の直し（2026-12-20）');
  {   /* B1: 答えを待つ間はその証の欄も止める・押した時の方が変わったら欄の文と止めの印に書かない・答えの版を持つ */
    const h = await whoOpen({ putHold: true });
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    const H = h.els.insBody.innerHTML;
    t('B1 保存の答えを待つ間は、その証の入力欄も止める（ほかの証は止めない）', /id="insKC" data-ins-f="kaigo.checkedOn" value="2026-12-18" max="[^"]+" disabled/.test(H) && /id="insKN" data-ins-f="kaigo\.na" disabled/.test(H) && !/id="insIC"[^>]*disabled/.test(H));
    h.click({ attrs: { 'data-ins-who': 'R002' } }); await tick();
    h.holds.put({ data: { ok: true, written: true, id: 2, rev: 5 } }); await tick(60);
    t('B1 押した後に別の方を開いたら、届いた答えを今の方の欄の文に書かない', !/保存しました/.test(h.els.insBody.innerHTML) && /見本 花子/.test(h.els.insBody.innerHTML));
    t('B1 前の方の答えが届いた後も、今の方の同じ証の欄は止まっていない', !/id="insKC"[^>]*disabled/.test(h.els.insBody.innerHTML) && !/data-ins-save="kaigo"[^>]*disabled/.test(h.els.insBody.innerHTML));
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-17', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    const p2 = h.rpcs('res_ins_put')[1];
    t('B1 今の方の同じ証は保存を押せば送れる（前の方の番号で送らない）', p2 && p2.args.p_resident === 'R002' && p2.args.p_checked === '2026-12-17', p2 && p2.args);
    h.holds.put({ data: { ok: true, written: true, id: 2, rev: 6 } }); await tick(60);
  }
  {
    const h2 = await whoOpen({ put: () => ({ ok: true, written: true, id: 2, rev: 7 }) });
    h2.setListFail(true);
    h2.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h2.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    h2.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-19', type: 'date' });
    h2.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    const ps = h2.rpcs('res_ins_put');
    t('B1 保存できたら答えの版を持つ（読み直せなくても次の保存は新しい版で送る）', ps.length === 2 && ps[0].args.p_rev === null && ps[1].args.p_rev === 7, ps.map((x) => x.args.p_rev));
  }
  {   /* B2: 本物のブラウザの順（input の後に change）でも印が出る・描き直さない・期の確かめは change の時だけ */
    const h = await whoOpen();
    const n0 = h.bodySets();
    h.fire('input', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    t('B2 input→change の順でも「保存していない入力があります」を出し、全体は描き直さない', h.stubs.insDirty_kaigo && h.stubs.insDirty_kaigo.hidden === false && h.bodySets() === n0);
    h.fire('input', { attrs: { 'data-ins-f': 'futan.rate' }, value: '2', type: 'select-one' });
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '2', type: 'select-one' });
    h.fire('input', { attrs: { 'data-ins-f': 'futan.validTo' }, value: '2026-07-31', type: 'select-one' });
    h.fire('change', { attrs: { 'data-ins-f': 'futan.validTo' }, value: '2026-07-31', type: 'select-one' });
    await tick();
    t('B2 負担割合証の期を変える確かめは change の時だけ（窓は1回）', h.confirms.length === 1 && /期を変えますか/.test(h.confirms[0]), h.confirms);
    const H = h.els.insBody.innerHTML;
    t('B5 負担割合証の期の選択肢に同じ期を2つ並べない', (H.match(/<option value="2027-07-31"/g) || []).length === 1, H.match(/<option value="20\d\d-07-31"/g));
  }
  {   /* B3: 7月の一覧は1行保存しても全件の読み直しと全体の描き直しをしない */
    const h = await opened({ today: '2027-07-05', list: listOf('2027-07-05') });
    h.fire('input', { attrs: { 'data-ins-jrate': 'R001' }, value: '3', type: 'select-one' });   // ほかの行の入力中の値
    h.fire('input', { attrs: { 'data-ins-jrate': 'R002' }, value: '2', type: 'select-one' });
    h.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: '2', type: 'select-one' });
    t('B2 7月の一覧も input→change の順で「保存していません」を出す', h.stubs.insJD_R002 && h.stubs.insJD_R002.hidden === false);
    const n0 = h.bodySets(), l0 = h.rpcs('res_ins_list').length;
    h.click({ attrs: { 'data-ins-jsave': 'R002' } }); await tick(60);
    t('B3 1行保存しても全件を読み直さず、全体を描き直さない（ほかの行の入力を落とさない）', h.rpcs('res_ins_list').length === l0 && h.bodySets() === n0, [h.rpcs('res_ins_list').length, l0, h.bodySets(), n0]);
    t('B3 保存した行・上の数・下の1行だけを描き直す', /確かめ済み/.test(h.stubs.insJRow_R002.innerHTML) && /保存しました/.test(h.stubs.insJRow_R002.innerHTML) && /確かめ済み 1／全 3/.test(h.stubs.insJSum.innerHTML) && /負担割合証の切り替え/.test(h.stubs.insNotice.value), h.stubs.insJSum.innerHTML);
    h.fire('change', { attrs: { 'data-ins-jrate': 'R003' }, value: '1', type: 'select-one' });
    h.click({ attrs: { 'data-ins-jsave': 'R003' } }); await tick(60);
    const ps = h.rpcs('res_ins_put');
    t('B3 手元の行に答えの版を入れる（同じ方の2回目は新しい版で送る）', ps.length === 2);
    h.click({ attrs: { 'data-ins-jsave': 'R002' } }); await tick(60);
    const p3 = h.rpcs('res_ins_put')[2];
    t('B3 保存した行をもう一度保存すると、答えの版（rev）を添える', p3 && p3.args.p_rev === 2 && p3.args.p_rate === 2, p3 && p3.args);
  }
  {   /* B4: 閉じた時は入口のボタンを隠さず件数の文だけ直す・読めなければ前の文のまま・焦点は入口のボタン */
    const h = await opened({ fromBtn: true });
    h.ctx.SUAuth.client = ((c) => () => { const x = c(); const r = x.rpc; x.rpc = (n, a) => (n === 'res_ins_count' ? (h.calls.push({ rpc: n, args: a }), Promise.resolve({ data: { ok: true, ver: 1, over: 0, d30: 1, d60: 0 } })) : r(n, a)); return x; })(h.ctx.SUAuth.client);
    h.click({ id: 'insClose' }); await tick(60);
    t('B4 閉じると入口のボタンは出たまま、件数の文だけ直す・焦点は入口のボタン', h.els.insOpen.hidden === false && h.els.insOpen.textContent === '🪪 証の期限（30日1）' && h.focused() === 'insOpen', [h.els.insOpen.hidden, h.els.insOpen.textContent, h.focused()]);
    const h2 = await opened({ fromBtn: true });
    h2.ctx.SUAuth.client = ((c) => () => { const x = c(); const r = x.rpc; x.rpc = (n, a) => (n === 'res_ins_count' ? Promise.resolve({ error: { message: 'Failed to fetch' } }) : r(n, a)); return x; })(h2.ctx.SUAuth.client);
    h2.click({ id: 'insClose' }); await tick(60);
    t('B4 閉じた後に数が読めなかった時は、前の文のまま出しておく', h2.els.insOpen.hidden === false && h2.els.insOpen.textContent === '🪪 証の期限（切れ1・30日2）');
    const h3 = harness();
    h3.ctx.RmHvMed.gate(); await tick();
    t('B4 ほかの窓（受診の結果の薬）の入口は今までどおり（refresh を持たない）', typeof h3.ctx.RmHvMed.refresh === 'undefined' && typeof h3.ctx.RmIns.refresh === 'function');
  }
  {   /* B6: 写しの「開く」の答えが届いた時に窓が閉じていたら開いたタブを閉じる・「消す」は確かめの前に止める */
    let w = null, release;
    const h = await whoOpen({ resLive: true, win: () => (w = { closed: false, close() { this.closed = true; }, location: {} }), confirmHold: true });
    h.ctx.SUDocLive = Object.assign({}, h.ctx.SUDocLive, { open: () => new Promise((r) => { release = r; }) });
    h.click({ attrs: { 'data-ins-dopen': 'dAAAAAAAAAAAA' } }); await tick();
    h.ctx.RmIns.purge();
    release({ ok: true, blob: {} }); await tick();
    t('B6 開く: 答えが届いた時に窓を捨てていたら、開いたタブを閉じる（中身を出さない）', w && w.closed === true && !w.location.href);
    const h2 = await whoOpen({ resLive: true, confirmHold: true });
    h2.click({ attrs: { 'data-ins-ddel': 'dAAAAAAAAAAAA' } }); await tick();
    h2.click({ attrs: { 'data-ins-ddel': 'dAAAAAAAAAAAA' } }); await tick();
    t('B6 消す: 確かめを聞く前に止める（2回押しても確かめの窓は1つ）', h2.confirms.length === 1, h2.confirms.length);
    h2.holds.confirm(false); await tick();
    t('B6 消す: やめたら止めを外す', !/data-ins-ddel="dAAAAAAAAAAAA" disabled/.test(h2.els.insBody.innerHTML));
  }
  {   /* B7: 医療の期限の上限は「今日の年に11を足した同じ月日」・日付が変わっていたら保存の前に読み直す */
    const L = listOf('2029-01-10');
    const h = await whoOpen({ list: L, today: '2029-01-10' });
    h.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2040-01-11', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'iryo' } }); await tick();
    t('B7 上限の次の日（2040-01-11）は送らない（前の作りの「今日＋4018日」なら通っていた）', h.rpcs('res_ins_put').length === 0 && /今日の11年後まで/.test(h.els.insBody.innerHTML));
    h.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2040-01-10', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'iryo' } }); await tick();
    t('B7 上限の日（2040-01-10）は送る', h.rpcs('res_ins_put').length === 1 && h.rpcs('res_ins_put')[0].args.p_valid_to === '2040-01-10');
    const h2 = await whoOpen();
    const l0 = h2.rpcs('res_ins_list').length;
    h2.setNow(Date.parse('2026-12-21T03:00:00Z'));
    h2.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    h2.click({ attrs: { 'data-ins-save': 'iryo' } }); await tick(60);
    const H = h2.els.insBody.innerHTML;
    t('B7 窓を開いたまま日付が変わっていたら、保存の前に読み直す（送らない・入力は残す）', h2.rpcs('res_ins_put').length === 0 && h2.rpcs('res_ins_list').length === l0 + 1 && /日付が変わったので読み直しました/.test(H) && /value="2027-03-31"/.test(H));
  }
  {   /* C3: 札の文（入口の insLabel とメニューの badgeText）が食い違ったら落ちる */
    const h = harness(), R = h.ctx.RmLazy.insLabel, B = require(path.join(ROOT, 'res-ins-calc.js')).badgeText;
    const vals = [0, 1, 7, 12, -1, 1.5, '1', null, undefined], bad = [];
    for (const a of vals) for (const b of vals) for (const c of vals) {
      const d = { ok: true, over: a, d30: b, d60: c }, l = R(d), x = B(d);
      const ok = l === null ? x === '' : (l === '🪪 証の期限' + (x ? '（' + x.replace(/^証 /, '') + '）' : '') && (x !== '' || (a === 0 && b === 0 && c === 0)));
      if (!ok) bad.push([d, l, x]);
    }
    [null, {}, { ok: false, over: 1, d30: 0, d60: 0 }, { ok: true }].forEach((d) => { if (R(d) !== null || B(d) !== '') bad.push([d, R(d), B(d)]); });
    t('C3 入口の文とメニューの札の文は、どの答えでも同じ数え方（' + vals.length ** 3 + '通りと崩れた答え）', bad.length === 0, bad.slice(0, 3));
    const SRC = read('rm-ins.js');
    t('C3 証の名前の表は calc の1か所から作る（rm-ins.js に名前を直書きしない）', /var CARD_KIND = C\.CARD_LABEL;/.test(SRC) && !/kaigo:\s*'介護保険の被保険者証'/.test(SRC));
  }

  say('■ 試験の空回りを埋める（2026-12-20）');
  {   /* F1: 写しを付ける道。送るファイル名・題に元のファイル名（氏名入り）を出さない */
    const h = await whoOpen({ resLive: true });
    const sent = [];
    const real = h.ctx.SUDocLive;
    h.ctx.SUDocLive = Object.assign({}, real, { res: (b, u, op) => { sent.push(b); return b.action === 'uploadFile' ? Promise.resolve({ ok: true }) : real.res(b, u, op); } });
    h.fire('change', { attrs: { 'data-ins-dkind': '1' }, value: 'futan', type: 'select-one' });
    h.fire('change', { attrs: { 'data-ins-dfile': '1' }, files: [{ name: '架空一郎_負担割合証.pdf', type: 'application/pdf', size: 3 }], type: 'file' });
    h.click({ id: 'insDUp' }); await tick(60);
    const up = sent.filter((b) => b.action === 'uploadFile')[0];
    t('F1 写しを付ける: 種類と日付の名前で送り、元のファイル名（氏名入り）を送らない', up && up.name === '負担割合証_2026-12-20.pdf' && up.title === '負担割合証' && up.kind === 'futan' && up.owner === 'R001' && !/架空/.test(JSON.stringify(up)), up && { name: up.name, title: up.title });
    t('F1 付けたら「付けました」と出し、一覧を読み直す', /付けました。/.test(h.els.insBody.innerHTML));
  }
  {   /* F2: 写しの一覧の遅れた答え（別の方へ移った後・devGen が変わった後）を捨てる */
    let rel = [];
    const h = await opened({ resLive: true });
    const real = h.ctx.SUDocLive;
    h.ctx.SUDocLive = Object.assign({}, real, { res: (b) => (b.action === 'filesGet' ? new Promise((r) => rel.push([b.owner, r])) : real.res(b)) });
    h.click({ attrs: { 'data-ins-who': 'R001' } }); await tick();
    h.click({ id: 'insBack' }); await tick();
    h.click({ attrs: { 'data-ins-who': 'R002' } }); await tick();
    rel[0][1]({ ok: true, files: [{ fid: 'dOLDOLDOLDOLD', kind: 'kaigo', addedAt: '2026-12-01T00:00:00Z' }] }); await tick();
    t('F2 別の方へ移った後に届いた前の方の写しの一覧は捨てる', rel[0][0] === 'R001' && !/dOLDOLDOLDOLD/.test(h.els.insBody.innerHTML));
    h.ctx.devGen++;
    rel[1][1]({ ok: true, files: [{ fid: 'dNEWNEWNEWNEW', kind: 'kaigo', addedAt: '2026-12-01T00:00:00Z' }] }); await tick();
    t('F2 devGen が変わった後に届いた写しの一覧は捨てる', rel[1][0] === 'R002' && !/dNEWNEWNEWNEW/.test(h.els.insBody.innerHTML));
    rel = [];
  }
  {   /* F3: 読んでいる最中の purge の後に答えが届いても何も描かない */
    let release;
    const h = await opened({ listHold: () => new Promise((r) => { release = () => r({ data: listOf() }); }) });
    h.ctx.RmIns.purge();
    const n0 = h.bodySets();
    release(); await tick(60);
    t('F3 読んでいる最中に purge した後に届いた一覧は描かない', h.els.insBody.innerHTML === '' && h.bodySets() === n0);
  }
  {   /* F4: 1人分の欄で対象外にした時は p_rate を null で送る */
    const h = await whoOpen();
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '2', type: 'select-one' });
    h.fire('change', { attrs: { 'data-ins-f': 'futan.na' }, checked: true, type: 'checkbox' });
    h.click({ attrs: { 'data-ins-save': 'futan' } }); await tick();
    const p = h.rpcs('res_ins_put')[0];
    t('F4 1人分の欄で対象外にした時は、割合を選んでいても p_rate を null で送る', p && p.args.p_na === true && p.args.p_rate === null, p && p.args);
  }
  {   /* F5: 入口の件数の答えは devGen が変わった後なら捨てる */
    const h = harness({ countHold: true });
    h.ctx.RmIns.gate(); await tick();
    h.ctx.devGen++;
    h.holds.count({ data: { ok: true, ver: 1, over: 2, d30: 0, d60: 0 } }); await tick();
    t('F5 件数の答えが届く前に端末の用途が変わったら、入口を出さない', h.els.insOpen.hidden === true && h.els.insOpen.textContent === '');
  }

  say('■ 負担割合証の記録の取り消し（統合 0238 の res_ins_del）');
  {
    const h = await whoOpen();
    await tick();
    const H = h.els.insBody.innerHTML;
    t('I 今選んでいる期の行がある時だけ「この期の記録を取り消す」を出す', /data-ins-fdel="1"[^>]*>この期の記録を取り消す/.test(H));
    h.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    const d = h.rpcs('res_ins_del').filter((c) => c.args.p_id !== 0)[0];
    t('I 押すと確かめの窓（期の文）を出し、番号と版だけを送り、読み直す', h.confirms.length === 1 && /2026年8月〜2027年7月31日までの負担割合証の記録を取り消します。よろしいですか/.test(h.confirms[0]) &&
      d && JSON.stringify(Object.keys(d.args).sort()) === '["p_id","p_rev"]' && d.args.p_id === 1 && d.args.p_rev === 3 && /取り消しました。/.test(h.els.insBody.innerHTML) && h.rpcs('res_ins_list').length === 2);
    const h0 = await whoOpen({ confirm: false });
    h0.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    t('I 確かめでやめたら送らない', h0.rpcs('res_ins_del').filter((c) => c.args.p_id !== 0).length === 0 && !/data-ins-fdel="1" disabled/.test(h0.els.insBody.innerHTML));
    const h2 = await whoOpen({ del: () => ({ ok: false, error: 'conflict', row: null }) });
    h2.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    t('I conflict（row が null でも）: 「取り消しました」と出さず理由を出して読み直す', !/取り消しました。/.test(h2.els.insBody.innerHTML) && /ほかの人が先に直しました。読み直します。取り消してはいません。/.test(h2.els.insBody.innerHTML) && h2.rpcs('res_ins_list').length === 2);
    const h3 = await whoOpen({ del: () => ({ ok: false, error: 'badkind' }) });
    h3.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    t('I badkind: 「取り消しました」と出さず理由を出す', !/取り消しました。/.test(h3.els.insBody.innerHTML) && /取り消せませんでした/.test(h3.els.insBody.innerHTML));
    const h4 = await whoOpen({ noDel: true });
    await tick();
    t('I 口が無い（PGRST202）時はボタンを出さず、ほかは今までどおり', !/data-ins-fdel/.test(h4.els.insBody.innerHTML) && /負担割合証を保存/.test(h4.els.insBody.innerHTML) && h4.notes.length === 0);
    const h5 = await whoOpen();
    h5.click({ attrs: { 'data-ins-who': 'R002' } }); await tick();
    t('I 今選んでいる期の行が無い方には出さない', !/data-ins-fdel/.test(h5.els.insBody.innerHTML));
    const hf = await whoOpen({ role: 'field' });
    hf.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    t('I 現場の端末では取り消しの口を呼ばない（口の確かめも）', hf.rpcs('res_ins_del').length === 0);
    /* 窓を開いたまま端末の用途が現場へ変わった時（devGen が進む前）も、窓の部品が自分で止める */
    const hp = await opened();
    hp.ctx.getDeviceRole = () => 'field';
    hp.click({ attrs: { 'data-ins-who': 'R001' } }); await tick(60);
    t('I 窓を開いたまま現場の端末へ変わったら、口の確かめを送らない', hp.rpcs('res_ins_del').length === 0);
    const hq = await whoOpen();
    await tick();
    hq.ctx.getDeviceRole = () => 'field';
    hq.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    t('I 窓を開いたまま現場の端末へ変わったら、取り消しの確かめも送りもしない', hq.confirms.length === 0 && hq.rpcs('res_ins_del').filter((c) => c.args.p_id !== 0).length === 0);
    const hs = await whoOpen({ confirmHold: true });
    await tick();
    hs.click({ attrs: { 'data-ins-fdel': '1' } }); await tick();
    hs.ctx.getDeviceRole = () => 'field';
    hs.holds.confirm(true); await tick(60);
    t('I 確かめている間に現場の端末へ変わったら送らない', hs.rpcs('res_ins_del').filter((c) => c.args.p_id !== 0).length === 0);
    const hg = await whoOpen();
    await tick();
    const L = listOf(); L.rows = L.rows.filter((r) => !(r.rid === 'R001' && r.kind === 'futan'));
    hg.setList(L);
    hg.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    const HG = hg.els.insBody.innerHTML;
    t('I 取り消した後は読み直した一覧から行が消え、ボタンも割合も出ない', /取り消しました。/.test(HG) && !/data-ins-fdel/.test(HG) && !/<option value="1" selected>1割/.test(HG) && !/value="2026-08-01"/.test(HG), HG.match(/insFR[\s\S]{0,200}/));
    const all = JSON.stringify(h.rpcs('res_ins_del'));
    t('I 取り消しの引数に氏名が出ない', !/架空|見本|onerror/.test(all));
  }

  say('■ 2回目の検品の直し（2026-12-20）');
  async function whoOpen2(o) {
    const h = await opened(o);
    h.click({ attrs: { 'data-ins-who': 'R001' } }); await tick();
    return h;
  }
  const jsel = (H, rid) => { const i = H.indexOf('data-ins-jrate="' + rid + '"'); return i < 0 ? '' : H.slice(i, H.indexOf('</select>', i)); };
  {   /* M2: 「戻る」で閉じる時はブラウザの窓で聞く（画面の中の窓を使わない）・ボタンは今のまま */
    const h = await whoOpen2({ bconfirm: false });
    h.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    const n0 = h.calls.filter((c) => c.nav === 'enter').length;
    const r = h.ctx.RmIns.close(true);
    t('M2 戻る: 入力がある時はブラウザの窓（window.confirm）で聞き、画面の中の窓（SUDialog）は使わない', h.bconfirms.length === 1 && /閉じると消えます/.test(h.bconfirms[0]) && h.confirms.length === 0, [h.bconfirms, h.confirms]);
    t('M2 戻る: やめたら開いたままで、その場で false を返し、戻るの段を積み直す', r === false && h.els.mIns.classList.contains('on') && h.calls.filter((c) => c.nav === 'enter').length === n0 + 1);
    const h2 = await whoOpen2();
    h2.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    h2.wl.popstate.forEach((f) => f({}));
    t('M2 戻る（popstate）: 閉じてよいと答えたら閉じ、画面の中の窓は出さない', h2.bconfirms.length === 1 && h2.confirms.length === 0 && !h2.els.mIns.classList.contains('on'));
    const h3 = await whoOpen2();
    h3.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    h3.click({ id: 'insClose' }); await tick();
    t('M2 ボタンで閉じる時は今のまま画面の中の窓（SUDialog）で聞く', h3.confirms.length === 1 && h3.bconfirms.length === 0 && !h3.els.mIns.classList.contains('on'));
  }
  {   /* T1: 保存していない入力がある時の確かめを、別の方を開く・一覧へ戻る・戻る・頁を離れるの4つの道で確かめる */
    const h = await whoOpen2({ confirm: false, bconfirm: false });
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h.click({ attrs: { 'data-ins-who': 'R002' } }); await tick();
    let H = h.els.insBody.innerHTML;
    t('T1 別の方を開く: 確かめを出し、やめたら前の方の欄と入力のまま', h.confirms.length === 1 && /別の方を開くと消えます/.test(h.confirms[0]) && /架空 一郎/.test(H) && !/見本 花子/.test(H), h.confirms);
    h.click({ id: 'insBack' }); await tick();
    H = h.els.insBody.innerHTML;
    t('T1 一覧へ戻る: 確かめを出し、やめたら欄と入力のまま', h.confirms.length === 2 && /一覧へ戻ると消えます/.test(h.confirms[1]) && /id="insBack"/.test(H) && !/data-ins-who=/.test(H));
    const ev = { prevented: 0, preventDefault() { this.prevented++; } };
    h.wl.beforeunload.forEach((f) => f(ev));
    t('T1 頁を離れる（beforeunload）: 入力がある時はブラウザの確かめを出す', ev.prevented === 1 && ev.returnValue === '');
    h.ctx.RmIns.close(true);
    t('T1 戻る: 入力がある時は確かめる（やめたら開いたまま）', h.bconfirms.length === 1 && h.els.mIns.classList.contains('on'));
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    const pk = h.rpcs('res_ins_put')[0];
    t('T1 3つの道でやめた後も、前の方の入力が残っている（保存すると前の方の番号と入れた日で送る）', pk && pk.args.p_resident === 'R001' && pk.args.p_checked === '2026-12-18', pk && pk.args);
    const h2 = await whoOpen2();
    const ev2 = { prevented: 0, preventDefault() { this.prevented++; } };
    h2.wl.beforeunload.forEach((f) => f(ev2));
    h2.click({ attrs: { 'data-ins-who': 'R002' } }); await tick();
    t('T1 入力が無い時は、頁を離れる・別の方を開くで確かめない', ev2.prevented === 0 && h2.confirms.length === 0 && /見本 花子/.test(h2.els.insBody.innerHTML));
    const h3 = await opened({ today: '2027-07-05', list: listOf('2027-07-05') });
    h3.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: '2', type: 'select-one' });
    const ev3 = { prevented: 0, preventDefault() { this.prevented++; } };
    h3.wl.beforeunload.forEach((f) => f(ev3));
    t('T1 7月の一覧の保存していない行も、頁を離れる前に確かめる', ev3.prevented === 1);
  }
  {   /* T2: 取り消しの確かめの前に止める・L2: 保存していない負担割合証の入力も消えると書き添える */
    const h = await whoOpen2({ confirmHold: true });
    await tick();
    h.click({ attrs: { 'data-ins-fdel': '1' } }); await tick();
    t('T2 取り消し: 確かめを待つ間はボタンと負担割合証の欄を止める', /data-ins-fdel="1" disabled/.test(h.els.insBody.innerHTML) && /id="insFR"[^>]*disabled/.test(h.els.insBody.innerHTML));
    h.click({ attrs: { 'data-ins-fdel': '1' } }); await tick();
    t('T2 取り消し: 確かめを聞く前に止める（2回押しても確かめの窓は1つ）', h.confirms.length === 1, h.confirms.length);
    t('L2 入力が無い時は「保存していない負担割合証の入力も消えます」を書かない', !/保存していない負担割合証の入力も消えます/.test(h.confirms[0]));
    h.holds.confirm(false); await tick();
    const h2 = await whoOpen2({ confirm: false });
    await tick();
    h2.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '2', type: 'select-one' });
    h2.click({ attrs: { 'data-ins-fdel': '1' } }); await tick();
    t('L2 負担割合証の欄に保存していない入力がある時は、確かめの文に「保存していない負担割合証の入力も消えます。」を足す',
      h2.confirms.length === 1 && /記録を取り消します。保存していない負担割合証の入力も消えます。よろしいですか/.test(h2.confirms[0]), h2.confirms);
    const h3 = await whoOpen2({ confirm: false });
    await tick();
    h3.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '2027-03-31', type: 'date' });
    h3.click({ attrs: { 'data-ins-fdel': '1' } }); await tick();
    t('L2 ほかの証（医療）の入力だけの時は書き添えない', h3.confirms.length === 1 && !/保存していない負担割合証の入力/.test(h3.confirms[0]));
  }
  {   /* T3: 写しを消す側も確かめの前に止める（2回押しで窓が2つ積まれない） */
    const h = await whoOpen2({ resLive: true, confirmHold: true });
    h.click({ attrs: { 'data-ins-ddel': 'dAAAAAAAAAAAA' } }); await tick();
    t('T3 写しを消す: 確かめを待つ間は「消す」と「写しを付ける」を止める', /data-ins-ddel="dAAAAAAAAAAAA" disabled/.test(h.els.insBody.innerHTML) && /id="insDUp" disabled/.test(h.els.insBody.innerHTML));
    h.click({ attrs: { 'data-ins-ddel': 'dAAAAAAAAAAAA' } }); await tick();
    t('T3 写しを消す: 2回押しても確かめの窓は1つ', h.confirms.length === 1);
    h.holds.confirm(false); await tick();
  }
  {   /* T4: 7月の一覧の conflict では、その行の下書きを捨てて読み直した値を出す */
    const h = await opened({ today: '2027-07-05', list: listOf('2027-07-05'), put: () => ({ ok: false, error: 'conflict', row: null }) });
    h.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: '3', type: 'select-one' });
    h.click({ attrs: { 'data-ins-jsave': 'R002' } }); await tick(60);
    const H = h.els.insBody.innerHTML, sel = jsel(H, 'R002');
    t('T4 7月の一覧の conflict: その行の下書きを捨て、読み直した値（未選択）を出し、理由を出す',
      sel && !/value="3" selected/.test(sel) && /ほかの人が先に直しました。読み直します。/.test(H) && h.rpcs('res_ins_list').length === 2, sel.slice(0, 200));
    const ev = { prevented: 0, preventDefault() { this.prevented++; } };
    h.wl.beforeunload.forEach((f) => f(ev));
    t('T4 捨てた下書きは保存していない入力に数えない', ev.prevented === 0);
  }
  {   /* L4: 通信が返らない時は20秒で打ち切る */
    const h = await whoOpen2({ putHold: true });
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    t('L4 保存: 答えを待つ間は欄を止める', /id="insKC"[^>]*disabled/.test(h.els.insBody.innerHTML));
    h.fireLong(); await tick(60);
    let H = h.els.insBody.innerHTML;
    t('L4 保存: 時間切れは「保存できたか確かめられませんでした」へ流し、止めた欄を戻し、入力を残す',
      /保存できたか確かめられませんでした/.test(H) && !/保存しました/.test(H) && !/id="insKC"[^>]*disabled/.test(H) && !/data-ins-save="kaigo"[^>]*disabled/.test(H) && /value="2026-12-18"/.test(H), H.slice(H.indexOf('insKC') - 10, H.indexOf('insKC') + 200));
    const h2 = await whoOpen2({ delHold: true });
    await tick();
    h2.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    h2.fireLong(); await tick(60);
    H = h2.els.insBody.innerHTML;
    t('L4 取り消し: 時間切れは「取り消せたか確かめられませんでした」と出し、止めたボタンを戻す',
      /取り消せたか確かめられませんでした/.test(H) && !/取り消しました。/.test(H) && !/data-ins-fdel="1" disabled/.test(H));
    const h3 = await opened({ listHold: () => new Promise(() => {}) });
    h3.fireLong(); await tick(60);
    t('L4 一覧: 時間切れは「読めませんでした」と出す', /読めませんでした。「読み直す」を押してください/.test(h3.els.insBody.innerHTML));
  }
  {   /* 構造 2: 閉じた後の読み直しで、ログインを確かめられなかった（error）時は捨てない */
    const h = await opened({ fromBtn: true });
    h.ctx.SUAuth.check = () => Promise.resolve({ status: 'error', message: 'x' });
    h.click({ id: 'insClose' }); await tick(60);
    t('B4 閉じた後の確かめが error（通信で確かめられない）の時は、入口のボタンと前の文をそのまま残す',
      h.els.insOpen.hidden === false && h.els.insOpen.textContent === '🪪 証の期限（切れ1・30日2）', [h.els.insOpen.hidden, h.els.insOpen.textContent]);
    const h2 = await opened({ fromBtn: true });
    h2.ctx.SUAuth.check = () => Promise.resolve({ status: 'signed_out' });
    h2.click({ id: 'insClose' }); await tick(60);
    t('B4 閉じた後の確かめが signed_out（ログインしていない）の時は捨ててボタンを隠す', h2.els.insOpen.hidden === true);
    const h3 = await opened();
    h3.ctx.SUAuth.check = () => Promise.resolve({ status: 'error' });
    const c0 = h3.rpcs('res_ins_count').length;
    h3.ctx.RmIns.gate(); await tick(60);
    t('B4 起動・端末の守りの確かめ（gate）は今までどおり error なら捨てる（窓を閉じ、ボタンを隠し、数を聞かない）',
      h3.els.insOpen.hidden === true && !h3.els.mIns.classList.contains('on') && h3.els.insBody.innerHTML === '' && h3.rpcs('res_ins_count').length === c0);
  }
  {   /* 構造 3: 窓を開いた時に添付の部品を読めなかったら、方を開いた時にもう一度読みに行く */
    const fail = ['su-doc-live.js'];
    const h = await whoOpen2({ fail });
    await tick(60);
    let H = h.els.insBody.innerHTML;
    t('構造3 添付の部品が読めないままなら「画面を読み込み直すと使えます。」と出し、期限の欄は使える',
      /証の写しの部品を読み込めませんでした。画面を読み込み直すと使えます。/.test(H) && /負担割合証を保存/.test(H) && !h.ctx.SUDocLive, H.slice(H.indexOf('証の写し（'), H.indexOf('証の写し（') + 300));
    fail.length = 0;
    h.click({ id: 'insBack' }); await tick();
    h.click({ attrs: { 'data-ins-who': 'R002' } }); await tick(60);
    H = h.els.insBody.innerHTML;
    t('構造3 次に方を開いた時にもう一度読み、読めたら写しの欄を使う（口が無い時の文になる）',
      !!h.ctx.SUDocLive && /証の写しは、準備ができてから付けられます。/.test(H) && !/証の写しの部品を読み込めませんでした/.test(H));
  }
  {   /* 構造 4: 一覧が 42501 で断られた時は、事務所・管理者だけの文を出し、記録に残さない */
    const h = await opened({ listHold: () => Promise.resolve({ error: { code: '42501', message: 'permission denied' } }) });
    t('構造4 一覧が 42501 で断られた時は「このアカウントでは読めません。事務所・管理者の…」と出し、su-errors に残さない',
      /このアカウントでは読めません。事務所・管理者のアカウントでログインし直してください。/.test(h.els.insBody.innerHTML) && h.notes.length === 0, h.notes);
    const h2 = await opened({ listHold: () => Promise.resolve({ error: { message: 'Failed to fetch' } }) });
    t('構造4 通信の失敗は今までどおり記録に残す', h2.notes.length === 1);
  }
  {   /* 構造 5: 7月の一覧の下書きは作った時の期を持ち、読み直して期が替わったら捨てて知らせる */
    const h = await opened({ today: '2027-05-31', list: listOf('2027-05-31') });
    h.click({ attrs: { 'data-ins-tab': 'july' } }); await tick();
    h.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: '2', type: 'select-one' });
    h.click({ id: 'insReload' }); await tick(60);
    let H = h.els.insBody.innerHTML;
    t('構造5 同じ期のまま読み直した時は、保存していない下書きを残す', /value="2" selected/.test(jsel(H, 'R002')) && !/期が替わったため/.test(H));
    h.setList(listOf('2027-06-01'));
    h.click({ id: 'insReload' }); await tick(60);
    H = h.els.insBody.innerHTML;
    t('構造5 読み直して期が替わったら、前の期の下書きを捨て「期が替わったため、保存していない入力を消しました。」と出す',
      !/value="2" selected/.test(jsel(H, 'R002')) && /期が替わったため、保存していない入力を消しました。/.test(H) && /2027年8月1日から 2028年7月31日まで/.test(H), jsel(H, 'R002').slice(0, 200));
    const ev = { prevented: 0, preventDefault() { this.prevented++; } };
    h.wl.beforeunload.forEach((f) => f(ev));
    t('構造5 捨てた下書きは保存していない入力に数えない', ev.prevented === 0);
  }

  say('■ 3回目の検品の直し（2026-12-20）');
  {   /* N1: 画面で打つ日付は 1900〜2200年だけ通す（確かめた日・期限・7月の一覧の1行） */
    const h = await whoOpen2();
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '0026-12-20', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    t('N1 確かめた日に年を2桁で打った「0026-12-20」は送らず「確かめた日を正しく入れてください。」', h.rpcs('res_ins_put').length === 0 && /確かめた日を正しく入れてください。/.test(h.els.insBody.innerHTML));
    h.fire('change', { attrs: { 'data-ins-f': 'iryo.validTo' }, value: '0026-12-20', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'iryo' } }); await tick();
    t('N1 医療の期限の「0026-12-20」は送らず「期限を正しく入れてください。」', h.rpcs('res_ins_put').length === 0 && /期限を正しく入れてください。/.test(h.els.insBody.innerHTML));
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '1900-01-01', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    const p = h.rpcs('res_ins_put')[0];
    t('N1 境目の 1900-01-01 は送る', p && p.args.p_checked === '1900-01-01', p && p.args);
    const hj = await opened({ today: '2027-07-05', list: listOf('2027-07-05') });
    hj.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: '2', type: 'select-one' });
    hj.fire('change', { attrs: { 'data-ins-jdate': 'R002' }, value: '0026-12-20', type: 'date' });
    hj.click({ attrs: { 'data-ins-jsave': 'R002' } }); await tick();
    t('N1 7月の一覧の1行も「0026-12-20」は送らず「確かめた日を正しく入れてください。」', hj.rpcs('res_ins_put').length === 0 && /確かめた日を正しく入れてください。/.test(hj.stubs.insJRow_R002 ? hj.stubs.insJRow_R002.innerHTML : hj.els.insBody.innerHTML));
  }
  /* N2: 保存・取り消しが「確かめられませんでした」で終わった後の読み直しで版を取り直す */
  const savedList = (checkedOn, rev) => { const L = listOf(); L.rows = L.rows.concat([{ id: 7, rid: 'R001', kind: 'kaigo', validTo: null, checkedOn, rate: null, sub: null, na: false, rev }]); return L; };
  const revPut = (rev) => (a) => (a.p_rev === rev ? { ok: true, written: true, id: 7, rev: rev + 1 } : { ok: false, error: 'conflict', row: null });
  async function timedOut() {
    const o = { putHold: true };
    const h = await whoOpen2(o);
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    h.fireLong(); await tick(60);
    o.putHold = false; o.put = revPut(5);
    return h;
  }
  {
    const h = await timedOut();
    t('N2 前提: 時間切れで「保存できたか確かめられませんでした」', /保存できたか確かめられませんでした/.test(h.els.insBody.innerHTML));
    h.setList(savedList('2026-12-18', 5));
    h.click({ id: 'insReload' }); await tick(60);
    let H = h.els.insBody.innerHTML;
    t('N2 遅れて保存が通っていた: 読み直すと「入力と同じ内容で保存されています。」と出し、「保存していない入力があります」を外す', /入力と同じ内容で保存されています。/.test(H) && /id="insDirty_kaigo" hidden/.test(H) && /id="insKC" data-ins-f="kaigo.checkedOn" value="2026-12-18"/.test(H), H.slice(H.indexOf('insKC') - 10, H.indexOf('insKC') + 500));
    const ev = { prevented: 0, preventDefault() { this.prevented++; } };
    h.wl.beforeunload.forEach((f) => f(ev));
    t('N2 保存できていた証は保存していない入力に数えない', ev.prevented === 0);
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-19', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    const ps = h.rpcs('res_ins_put'); H = h.els.insBody.innerHTML;
    t('N2 もう一度保存すると、読み直した行の版（5）で送り conflict にならず通る', ps.length === 2 && ps[1].args.p_rev === 5 && /保存しました。/.test(H) && !/ほかの人が先に直しました/.test(H), ps.map((x) => x.args.p_rev));
  }
  {
    const h = await timedOut();
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-17', type: 'date' });
    h.setList(savedList('2026-12-18', 5));
    h.click({ id: 'insReload' }); await tick(60);
    let H = h.els.insBody.innerHTML;
    t('N2 その後に入力を変えていた時は、入力と「保存していない入力があります」を残す（「入力と同じ内容で保存されています」と出さない）',
      /id="insKC" data-ins-f="kaigo.checkedOn" value="2026-12-17"/.test(H) && /id="insDirty_kaigo">/.test(H) && !/入力と同じ内容で保存されています。/.test(H));
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    const ps = h.rpcs('res_ins_put'); H = h.els.insBody.innerHTML;
    t('N2 入力を変えていた時も、版だけ替えて次の保存が conflict にならず通る（入れた値で送る）', ps.length === 2 && ps[1].args.p_rev === 5 && ps[1].args.p_checked === '2026-12-17' && /保存しました。/.test(H), ps.map((x) => x.args));
  }
  {
    const h = await timedOut();
    h.click({ id: 'insReload' }); await tick(60);
    let H = h.els.insBody.innerHTML;
    t('N2 保存できていなかった（行が無い）時は今のまま（入力・印・文を残し「入力と同じ内容で保存されています」と出さない）',
      /value="2026-12-18"/.test(H) && /id="insDirty_kaigo">/.test(H) && !/入力と同じ内容で保存されています。/.test(H) && /保存できたか確かめられませんでした/.test(H));
    const h2 = await timedOut();
    h2.setList(savedList('2026-12-10', 5));
    h2.click({ id: 'insReload' }); await tick(60);
    H = h2.els.insBody.innerHTML;
    t('N2 行が送った値と違う時も今のまま', /value="2026-12-18"/.test(H) && /id="insDirty_kaigo">/.test(H) && !/入力と同じ内容で保存されています。/.test(H));
    const h3 = await timedOut();
    h3.click({ attrs: { 'data-ins-who': 'R002' } }); await tick();
    h3.click({ attrs: { 'data-ins-who': 'R001' } }); await tick();
    h3.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h3.setList(savedList('2026-12-18', 5));
    h3.click({ id: 'insReload' }); await tick(60);
    const H3 = h3.els.insBody.innerHTML;
    t('N2 別の方を開いたら控えを捨てる（前の方へ戻って同じ値を入れ直し、読み直しても「入力と同じ内容で保存されています」と出さず、入力の印を残す）',
      !/入力と同じ内容で保存されています。/.test(H3) && /id="insDirty_kaigo">/.test(H3) && h3.confirms.length === 1, h3.confirms);
    const h4 = await timedOut();
    h4.click({ id: 'insBack' }); await tick();
    h4.click({ attrs: { 'data-ins-who': 'R001' } }); await tick();
    h4.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h4.setList(savedList('2026-12-18', 5));
    h4.click({ id: 'insReload' }); await tick(60);
    t('N2 一覧へ戻った時も控えを捨てる', !/入力と同じ内容で保存されています。/.test(h4.els.insBody.innerHTML) && /id="insDirty_kaigo">/.test(h4.els.insBody.innerHTML));
  }
  {
    const o = { delHold: true };
    const h = await whoOpen2(o);
    await tick();
    h.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    h.fireLong(); await tick(60);
    t('N2 前提: 取り消しの時間切れで「取り消せたか確かめられませんでした」', /取り消せたか確かめられませんでした/.test(h.els.insBody.innerHTML));
    const L = listOf(); L.rows = L.rows.filter((r) => !(r.rid === 'R001' && r.kind === 'futan'));
    h.setList(L);
    h.click({ id: 'insReload' }); await tick(60);
    const H = h.els.insBody.innerHTML;
    t('N2 遅れて取り消せていた: 読み直すと「取り消せていました。」と出し、欄は読み直した値（行なし）にする',
      /取り消せていました。/.test(H) && !/data-ins-fdel/.test(H) && !/<option value="1" selected>1割/.test(H) && !/取り消せたか確かめられませんでした/.test(H), H.match(/insFR[\s\S]{0,200}/));
    const h2 = await whoOpen2({ delHold: true });
    await tick();
    h2.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    h2.fireLong(); await tick(60);
    h2.click({ id: 'insReload' }); await tick(60);
    const H2 = h2.els.insBody.innerHTML;
    t('N2 行が残っていれば今のまま（「取り消せていました」と出さない）', !/取り消せていました。/.test(H2) && /取り消せたか確かめられませんでした/.test(H2) && /data-ins-fdel="1"/.test(H2));
  }
  {   /* N3: 「期が替わったため…」は7月の一覧に一度描かれるまで消さない */
    const h = await opened({ today: '2027-05-31', list: listOf('2027-05-31') });
    h.click({ attrs: { 'data-ins-tab': 'july' } }); await tick();
    h.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: '2', type: 'select-one' });
    h.click({ attrs: { 'data-ins-tab': 'due' } }); await tick();
    h.click({ attrs: { 'data-ins-who': 'R001' } }); await tick();
    h.setList(listOf('2027-06-01'));
    h.click({ id: 'insReload' }); await tick(60);
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2027-05-30', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    const l = h.rpcs('res_ins_list').length;
    h.click({ attrs: { 'data-ins-tab': 'july' } }); await tick();
    t('N3 1人分の欄を開いている間に期が替わり、保存の後の読み直しを挟んでも、7月の一覧を開いた時に「期が替わったため…」が出る',
      l === 3 && /期が替わったため、保存していない入力を消しました。/.test(h.els.insBody.innerHTML), l);
    h.click({ id: 'insReload' }); await tick(60);
    t('N3 一度描いた後の次の読み直しで消す', !/期が替わったため/.test(h.els.insBody.innerHTML));
  }
  {   /* N4: 6/1〜7/31 にマスタを次の期の割合へ先に直した方は、⚠ の代わりに知らせの1行を出す */
    const L = listOf('2027-07-20');
    L.people = [{ rid: 'R001', certEnd: '', copay: '2' }];
    L.rows = [{ id: 1, rid: 'R001', kind: 'futan', validTo: '2027-07-31', checkedOn: '2026-08-01', rate: 1, sub: null, na: false, rev: 3 },
      { id: 3, rid: 'R001', kind: 'futan', validTo: '2028-07-31', checkedOn: '2027-07-10', rate: 2, sub: null, na: false, rev: 1 }];
    const NOTE = '入居者マスタの負担割合は8月からの割合になっています（7月分までは1割）。';
    const h = await opened({ today: '2027-07-20', list: L });
    h.click({ attrs: { 'data-ins-tab': 'due' } }); await tick();
    let H = h.els.insBody.innerHTML;
    t('N4 期限の一覧の行: ⚠ の代わりに知らせの1行（落ち着いた色の .ins-msg）を出す', H.indexOf('<span class="ins-msg">' + NOTE + '</span>') > 0 && !/⚠ 入居者マスタの負担割合と違います/.test(H), H.slice(H.indexOf('ins-c-kd'), H.indexOf('ins-c-kd') + 300));
    h.click({ attrs: { 'data-ins-who': 'R001' } }); await tick();
    H = h.els.insBody.innerHTML;
    t('N4 1人分の欄: ⚠ の代わりに知らせの1行を ⚠ と同じ場所に出す', H.indexOf('<p class="ins-msg" role="status">' + NOTE + '</p>') > 0 && !/⚠ 今の期の割合/.test(H) && H.indexOf(NOTE) < H.indexOf('id="insFT"'));
    const L2 = JSON.parse(JSON.stringify(L)); L2.people[0].copay = '3';
    const h2 = await opened({ today: '2027-07-20', list: L2 });
    h2.click({ attrs: { 'data-ins-tab': 'due' } }); await tick();
    t('N4 どちらの期とも違う方は今までどおり ⚠ で、知らせは出さない', /⚠ 入居者マスタの負担割合と違います/.test(h2.els.insBody.innerHTML) && h2.els.insBody.innerHTML.indexOf('8月からの割合') < 0);
    const L3 = JSON.parse(JSON.stringify(L)); L3.rows = L3.rows.slice(1);
    const h3 = await opened({ today: '2027-07-20', list: L3 });
    h3.click({ attrs: { 'data-ins-tab': 'due' } }); await tick();
    t('N4 今の期の行が無い方には出さない', h3.els.insBody.innerHTML.indexOf('8月からの割合') < 0);
  }

  say('■ 保存の照合の検品の直し（2026-12-20）');
  const futRow = (o) => Object.assign({ id: 1, rid: 'R001', kind: 'futan', validTo: '2027-07-31', checkedOn: '2026-08-01', rate: 1, sub: null, na: false, rev: 3 }, o || {});
  const withRows = (rows) => { const L = listOf(); L.rows = L.rows.filter((r) => !(r.rid === 'R001' && r.kind === 'futan')).concat(rows); return L; };
  const fsel = (H) => { const i = H.indexOf('id="insFR"'); return i < 0 ? '' : H.slice(i, H.indexOf('</select>', i)); };
  async function delUnknown() {   // 取り消しを送り、時間切れで「確かめられませんでした」にする
    const o = { delHold: true };
    const h = await whoOpen2(o);
    await tick();
    h.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    h.fireLong(); await tick(60);
    return { h, o };
  }
  {   /* P1: 取り消しが確かめられなかった後に入れ直した負担割合証の入力は、読み直しで消さない */
    const { h } = await delUnknown();
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '3', type: 'select-one' });
    h.setList(withRows([]));
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);   // 介護保険の証の保存が通っただけで走る読み直し
    let H = h.els.insBody.innerHTML;
    t('P1 取り消しの後に入れ直した入力は、介護保険の証の保存の後の読み直しでも残し、「取り消せていました。保存していない入力は残しています。」と出す',
      h.rpcs('res_ins_list').length === 2 && /value="3" selected/.test(fsel(H)) && /id="insDirty_futan">/.test(H) && /取り消せていました。保存していない入力は残しています。/.test(H) && !/data-ins-fdel/.test(H), fsel(H).slice(0, 200));
    h.click({ attrs: { 'data-ins-save': 'futan' } }); await tick(60);
    const p = h.rpcs('res_ins_put').filter((c) => c.args.p_kind === 'futan')[0];
    t('P1 残した入力は、行が無いので新しい行（版 null）として保存する', p && p.args.p_rev === null && p.args.p_rate === 3, p && p.args);
    const { h: h2 } = await delUnknown();
    h2.setList(withRows([]));
    h2.click({ id: 'insReload' }); await tick(60);
    const H2 = h2.els.insBody.innerHTML;
    t('P1 送った時の欄のままなら今までどおり「取り消せていました。」で欄を読み直した値にする', /取り消せていました。/.test(H2) && !/保存していない入力は残しています/.test(H2) && !/selected>1割|selected>3割/.test(fsel(H2)) && /id="insDirty_futan" hidden/.test(H2));
  }
  {   /* P2: 取り消しを送る時に負担割合証の保存の控えも捨てる（conflict の文を上書きしない） */
    const o = { putHold: true, del: () => ({ ok: false, error: 'conflict', row: null }) };
    const h = await whoOpen2(o);
    await tick();
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '2', type: 'select-one' });
    h.click({ attrs: { 'data-ins-save': 'futan' } }); await tick();
    h.fireLong(); await tick(60);
    o.putHold = false;
    h.setList(withRows([futRow({ rate: 2, rev: 9 })]));
    h.click({ attrs: { 'data-ins-fdel': '1' } }); await tick(60);
    const H = h.els.insBody.innerHTML;
    t('P2 確かめられなかった保存の後に取り消すと conflict でも、「…取り消してはいません。」を「入力と同じ内容で保存されています。」で上書きしない',
      /ほかの人が先に直しました。読み直します。取り消してはいません。/.test(H) && !/入力と同じ内容で保存されています。/.test(H) && h.rpcs('res_ins_list').length === 2);
  }
  {   /* P4: 行が送った値と合わない読み直しでは控えを捨てない（遅れて届いた保存を次の読み直しで見る） */
    const h = await timedOut();
    h.click({ id: 'insReload' }); await tick(60);   // まだ届いていない（行が無い）
    h.setList(savedList('2026-12-18', 5));          // その後に保存が届いた
    h.click({ id: 'insReload' }); await tick(60);
    let H = h.els.insBody.innerHTML;
    t('P4 合わない読み直しの後に保存が入っても、次の読み直しで版を取り直す', /入力と同じ内容で保存されています。/.test(H) && /id="insDirty_kaigo" hidden/.test(H));
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-19', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    const ps = h.rpcs('res_ins_put'); H = h.els.insBody.innerHTML;
    t('P4 その次の保存は取り直した版（5）で送り conflict にならない', ps.length === 2 && ps[1].args.p_rev === 5 && /保存しました。/.test(H) && !/ほかの人が先に直しました/.test(H), ps.map((x) => x.args.p_rev));
  }
  {   /* P5: 負担割合証の期を変えていたら、その欄の版には触らない */
    const o = { putHold: true, list: withRows([futRow(), futRow({ id: 4, validTo: '2026-07-31', rate: 1, rev: 4 })]) };
    const h = await whoOpen2(o);
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '2', type: 'select-one' });
    h.click({ attrs: { 'data-ins-save': 'futan' } }); await tick();
    h.fireLong(); await tick(60);
    o.putHold = false;
    h.fire('change', { attrs: { 'data-ins-f': 'futan.validTo' }, value: '2026-07-31', type: 'select-one' }); await tick();
    h.fire('change', { attrs: { 'data-ins-f': 'futan.rate' }, value: '3', type: 'select-one' });
    h.setList(withRows([futRow({ rate: 2, rev: 9 }), futRow({ id: 4, validTo: '2026-07-31', rate: 1, rev: 4 })]));
    h.click({ id: 'insReload' }); await tick(60);
    h.click({ attrs: { 'data-ins-save': 'futan' } }); await tick(60);
    const p = h.rpcs('res_ins_put')[1];
    t('P5 期を変えた欄の版は替えない（別の期の行の版 9 を付けず、その期の版 4 で送る）', p && p.args.p_valid_to === '2026-07-31' && p.args.p_rev === 4 && !/入力と同じ内容で保存されています。/.test(h.els.insBody.innerHTML), p && p.args);
  }
  {   /* P6: 確かめられなくなる前に始めた読み直しの答えでは決めない（after の守り） */
    let rel = null;
    const o = { putHold: true };
    const h = await whoOpen2(o);
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-18', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick();
    o.listHold = () => new Promise((r) => { rel = r; });
    h.click({ id: 'insReload' }); await tick();                       // 読み直しを先に始める
    h.holds.put({ error: { message: 'Failed to fetch' } }); await tick(60);   // その後に保存が確かめられなくなる
    rel({ data: savedList('2026-12-18', 5) }); await tick(60);
    let H = h.els.insBody.innerHTML;
    t('P6 確かめられなくなる前に始めた読み直しの答えでは、行が送った値どおりでも決めない', !/入力と同じ内容で保存されています。/.test(H) && /id="insDirty_kaigo">/.test(H));
    o.listHold = null; h.setList(savedList('2026-12-18', 5));
    h.click({ id: 'insReload' }); await tick(60);
    t('P6 その後に始めた読み直しでは決める', /入力と同じ内容で保存されています。/.test(h.els.insBody.innerHTML));
  }
  {   /* P7: 同じ証をもう一度送る時は前の控えを捨てる */
    const h = await timedOut();
    /* 2回目の保存は断られる（baddate） */
    h.ctx.SUAuth.client = ((c) => () => { const x = c(); const r = x.rpc; x.rpc = (n, a) => (n === 'res_ins_put' ? (h.calls.push({ rpc: n, args: a }), Promise.resolve({ data: a.p_checked === '2026-12-17' ? { ok: false, error: 'baddate' } : { ok: true, written: true, id: 7, rev: 6 } })) : r(n, a)); return x; })(h.ctx.SUAuth.client);
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-17', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    h.setList(savedList('2026-12-18', 5));   // 1回目の保存が遅れて届いていた
    h.click({ id: 'insReload' }); await tick(60);
    h.fire('change', { attrs: { 'data-ins-f': 'kaigo.checkedOn' }, value: '2026-12-16', type: 'date' });
    h.click({ attrs: { 'data-ins-save': 'kaigo' } }); await tick(60);
    const ps = h.rpcs('res_ins_put');
    t('P7 送り直した後は前の控えで版を替えない（次の保存は前の版のまま送り、ほかの人の変更として確かめさせる）', ps.length === 3 && ps[2].args.p_rev === null, ps.map((x) => x.args.p_rev));
  }

  say('■ 対象外と割合ありの間の変化も知らせる（本人指示 2026-12-20）');
  {
    const L = listOf('2027-07-05');
    L.people = [{ rid: 'R001', certEnd: '', copay: '3' }, { rid: 'R002', certEnd: '', copay: '' }, { rid: 'R003', certEnd: '', copay: '2' }];
    L.rows = [{ id: 1, rid: 'R001', kind: 'futan', validTo: '2027-07-31', checkedOn: '2026-08-01', rate: 2, sub: null, na: false, rev: 1 },
      { id: 2, rid: 'R001', kind: 'futan', validTo: '2028-07-31', checkedOn: '2027-07-01', rate: null, sub: null, na: true, rev: 1 },   // (b) 2割→対象外
      { id: 3, rid: 'R002', kind: 'futan', validTo: '2027-07-31', checkedOn: '2026-08-01', rate: null, sub: null, na: true, rev: 1 },   // (c) 対象外→1割
      { id: 4, rid: 'R002', kind: 'futan', validTo: '2028-07-31', checkedOn: '2027-07-01', rate: 1, sub: null, na: false, rev: 1 }];
    const h = await opened({ today: '2027-07-05', list: L });
    const H = h.els.insBody.innerHTML;
    const rowOf = (rid) => { const i = H.indexOf('<tr id="insJRow_' + rid + '"'); return i < 0 ? '' : H.slice(i, H.indexOf('</tr>', i)); };
    const r1 = rowOf('R001'), r2 = rowOf('R002'), r3 = rowOf('R003');
    t('V 前の期が対象外の方は、前の欄に「対象外」を出す（「—」にしない）', /<td class="ins-j-prev"><span class="ins-lbl">前 <\/span>対象外<span class="ins-lbl"> →<\/span><\/td>/.test(r2), r2.slice(0, 300));
    t('V 2割→対象外・対象外→1割は、状態を「⚠ 割合が変わった」にし、行の色（ins-r-chg）を付ける',
      /class="ins-jr ins-r-chg"/.test(r1) && /⚠ 割合が変わった/.test(r1) && !/確かめ済み（対象外）/.test(r1) && /class="ins-jr ins-r-chg"/.test(r2) && /⚠ 割合が変わった/.test(r2));
    t('V 一覧の期の行がまだ無い方は色を付けず「まだ」', /class="ins-jr"/.test(r3) && !/ins-r-chg/.test(r3) && /<td class="ins-j-st">まだ/.test(r3));
    t('V 知らせる1行に「2割→対象外」「対象外→1割」を載せる', /架空 一郎 様 2割→対象外、見本 花子 様 対象外→1割/.test(H) && /割合が変わった方 2名/.test(H), (H.match(/<textarea[^>]*>[^<]*/) || [])[0]);
    /* 1行保存の後の描き直しも同じ判定（前が割合ありの方を対象外で保存） */
    const h2 = await opened({ today: '2027-07-05', list: listOf('2027-07-05') });
    h2.fire('change', { attrs: { 'data-ins-jrate': 'R002' }, value: 'na', type: 'select-one' });
    h2.click({ attrs: { 'data-ins-jsave': 'R002' } }); await tick(60);
    const st = h2.stubs.insJRow_R002;
    t('V 1行保存の後の描き直し: 前2割（入居者マスタ）→対象外は「⚠ 割合が変わった」・行の色・知らせる1行に載る',
      st && /ins-r-chg/.test(st.className) && /⚠ 割合が変わった/.test(st.innerHTML) && /見本 花子 様 2割→対象外/.test(h2.stubs.insNotice.value), st && [st.className, h2.stubs.insNotice.value]);
  }

  say('■ 置き方');
  {
    const SRC = read('rm-ins.js'), LZ = read('rm-lazy.js');
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
    t('窓の部品は console・端末の保存を使わず、大域の名前を足さない（RmLazy.mount で渡す）', !/console\.|localStorage|sessionStorage|indexedDB/.test(code) && !/window\.[A-Za-z_$][\w$]*\s*=(?!=)/.test(code) && /RmLazy\.mount\('ins'/.test(SRC));
    t('外部の AI の中継を呼ばない', !/su-ai|ai_|anthropic|openai/i.test(code));
    const FILES = (() => { const c = { document: { addEventListener() {}, getElementById() { return null; } } }; c.window = c; vm.createContext(c); vm.runInContext(LZ, c); return c.RmLazy.FILES; })();
    t('rm-lazy.js の表: 計算の部品と添付の部品の後に窓の部品・添付の部品は読めなくても開く', FILES.ins && FILES.ins.main.split('?')[0] === 'rm-ins.js' && FILES.ins.deps.map((s) => s.split('?')[0]).join() === 'res-ins-calc.js,su-doc-live.js' && FILES.ins.opt.length === 1 && FILES.ins.opt[0] === FILES.ins.deps[1]);
    const vs = [FILES.ins.deps[1]].concat(['staff-master.html', 'admission-flow.html'].map((f) => (/src="(su-doc-live\.js\?v=[^"]+)"/.exec(read(f)) || [])[1]));
    t('su-doc-live.js の版は3か所（職員マスタ・入居申込・調整・rm-lazy.js）で1種類', new Set(vs).size === 1 && !!vs[1], vs);
    const HTML = read('resident-master.html'), CSS = read('resident-master.css'), BOOT = read('resident-master-boot.js');
    t('入口のボタンは hidden で始まり、窓の箱がある', /<button class="bulk-open" id="insOpen" type="button" hidden>🪪 証の期限<\/button>/.test(HTML) && /<div class="modal" id="mIns" role="dialog" aria-modal="true" aria-labelledby="mInsH">/.test(HTML));
    t('印刷に出さない（窓とボタン）', /@media print\{#mIns,#insOpen\{display:none !important\}\}/.test(CSS));
    t('端末の守り（applyDeviceGuard）で purge・起動で gate を1行ずつ呼ぶ', /if\(typeof RmIns!=='undefined'&&RmIns\) RmIns\.purge\(\);/.test(BOOT) && /if\(typeof RmIns!=='undefined'&&RmIns\) RmIns\.gate\(\);/.test(BOOT));
    t('窓の部品と計算の部品は画面の札・先読みの指示に載せない', !/src="(rm-ins|res-ins-calc)\.js/.test(HTML) && !/href="(rm-ins|res-ins-calc)\.js/.test(HTML));
    const GI = read('.gitignore');
    t('公開の許可にある', ['res-ins-calc.js', 'rm-ins.js', 'su-ins-badge.js'].every((f) => new RegExp('^!/' + f.replace('.', '\\.') + '$', 'm').test(GI)));
  }

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
