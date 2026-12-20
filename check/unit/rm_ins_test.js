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
  const calls = [], notes = [], store = {}, sstore = {}, urls = [], listeners = {}, wl = {}, confirms = [];
  const cls = (init) => { const s = new Set(init || []); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; };
  const els = {
    insOpen: { id: 'insOpen', hidden: true, textContent: '', setAttribute() {}, removeAttribute() {} },
    mIns: { id: 'mIns', classList: cls(), contains: () => true },
    mInsH: { focus() {} },
    insBody: { innerHTML: '' },
    'sc-list': { classList: cls(['on']) }
  };
  const head = { appendChild(s) { setImmediate(() => { const f = s.src.split('?')[0]; if (o.fail && o.fail.includes(f)) { s.onerror && s.onerror(); return; } try { vm.runInContext(read(f), ctx); s.onload && s.onload(); } catch (e) { calls.push({ loadErr: f, e: String(e) }); s.onerror && s.onerror(); } }); }, removeChild() {} };
  let listAns = o.list || listOf(o.today);
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date, isFinite, Error, Uint8Array, Blob, atob, btoa,
    setTimeout: (f, ms) => (ms && ms >= 1000 ? 0 : setTimeout(f, 0)), clearTimeout() {},
    document: {
      getElementById: (id) => els[id] || null, head,
      createElement: () => ({}),
      addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); },
      querySelector: () => null, activeElement: null, contains: () => true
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
    SUDialog: { confirm: (m) => { confirms.push(m); return Promise.resolve(o.confirm !== false); }, busy: () => false }
  };
  ctx.window = ctx;
  if (o.login !== false) store['sb-abc-auth-token'] = '{}';
  if (o.role === 'field') store.su_device_role = 'field';
  ctx.SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: 'ok', role: o.acct || 'office', email: 'jimu@example.invalid' }),
    client: () => ({
      rpc: (n, a) => {
        calls.push({ rpc: n, args: a });
        if (o.none && (n === 'res_ins_count' || n === 'res_ins_list')) return Promise.resolve({ error: { code: 'PGRST202' } });
        if (n === 'res_ins_count') return Promise.resolve({ data: o.count || { ok: true, ver: 1, over: 1, d30: 2, d60: 0 } });
        if (n === 'res_ins_list') return o.listHold ? o.listHold() : Promise.resolve({ data: listAns });
        if (n === 'res_ins_put') return Promise.resolve({ data: o.put ? o.put(a) : { ok: true, written: true, id: 9, rev: 2 } });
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
  return { ctx, calls, els, notes, store, sstore, urls, confirms, wl, fire, click: (tg) => fire('click', tg), setList: (l) => { listAns = l; }, rpcs: (n) => calls.filter((c) => c.rpc && (!n || c.rpc === n)) };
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
    t('口が無い（PGRST202・0236 の前）時は入口を出さない（記録にも残さない）', h.els.insOpen.hidden === true && h.notes.length === 0);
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
