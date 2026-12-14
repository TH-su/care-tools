/* 受診の結果の薬の変更を入居者マスタへ渡す流れ（2026-12-05 本人指示）の画面の試験
   実行: node check/unit/hv_med_page_test.js
   守ること:
     A. 受診連絡（hospital-visit.html）: 渡すのは候補だけ（定期薬は書かない）。保存していなければ先に保存し、確かめてから渡す。
        反映済み・見送り・反映待ちを出し、反映済みは渡し直させない
     B. 入居者マスタ（rm-hvmed.js）: 事務所・管理者としてログインした事務所PCだけ。現場の端末では読まない。
        直し案は人が確かめてから反映し（自動で書かない）、同じ受け口（medCand 'apply'・srcKind '受診'）へ証明を添えて送る。
        反映・見送りは許された方だけ。反映できたら共通 DB に「反映済み」を残し、残せなかった時は押し直しで残し直せる
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const HV = require(path.join(ROOT, 'hv-med-calc.js'));
const HAL = require(path.join(ROOT, 'hv-med-alert.js'));
const YKC = require(path.join(ROOT, 'yakujo-calc.js'));
const YJTEXT = (() => { const g = {}; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'meds-yakka-yj.js'), 'utf8'), { window: g }); return g.MedsYakkaYJ; })();
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }
const tick = async (n) => { for (let i = 0; i < (n || 8); i++) await new Promise((r) => setImmediate(r)); };

const A = '見本A錠5mg 1錠 朝食後', B2 = '見本B錠10mg 2錠 朝夕食後', B1 = '見本B錠10mg 1錠 朝食後', C = '見本C錠 1錠 夕食後';
const BODY = '【受診前】\n' + A + '\n' + B2 + '\n\n【12/1 受診後】\n' + A + '\n' + B1 + '\n' + C + '\n\n所見: 架空の所見';
const VID = 'c0000000-0000-4000-8000-000000000001';

/* ════ A. 受診連絡 ════ */
const H = fs.readFileSync(path.join(ROOT, 'hospital-visit.html'), 'utf8');
function fnSrc(src, name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) return '';
  let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}') { d--; if (d === 0) return src.slice(i, j + 1); } }
  return '';
}
function hvHarness(opt) {
  opt = opt || {};
  const calls = [];
  const els = { 'rp-hvmed': { innerHTML: '' } };
  const ctx = {
    HvMedCalc: HV, calls, console: undefined, Date,
    $: (id) => els[id] || null,
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    gen: 0, saving: false, cur: { id: '20', name: '見本 丁' },
    draft: Object.assign({ id: VID, result_body: BODY }, opt.draft || {}),
    dirty: !!opt.dirty,
    isDirty_() { return ctx.dirty; }, readForm_() {},
    save_() { calls.push({ save: 1 }); if (opt.saveFail) return Promise.resolve(false); ctx.dirty = false; if (!ctx.draft.id) ctx.draft.id = VID; return Promise.resolve(true); },
    confirm_(m) { calls.push({ confirm: m }); return Promise.resolve(opt.answers ? opt.answers.shift() : true); },
    setMsg(id, txt) { calls.push({ msg: txt }); }, setSync() {}, toast(m) { calls.push({ toast: m }); }, note_() {},
    friendly_: () => '通信できませんでした', noDb_: (e) => !!(e && e.code === 'PGRST202'),
    rpc_(name, args) { calls.push({ rpc: name, args: JSON.parse(JSON.stringify(args)) }); return opt.rpc ? opt.rpc(name, args) : Promise.resolve({ ok: true, rows: [] }); },
  };
  vm.createContext(ctx);
  const errs = H.match(/var HVMED_ERR=\{[^}]*\};/);
  vm.runInContext(errs ? errs[0] : 'var HVMED_ERR={};', ctx);
  vm.runInContext("var hvMed={st:'ok',rows:[]}, hvSending=false;", ctx);
  ['loadHvMed_', 'hvMedRow_', 'whenWho_', 'hvMedHtml_', 'paintHvMed_', 'hvMedSend_'].forEach((n) => { const s = fnSrc(H, n); if (s) vm.runInContext(s, ctx); });
  if (opt.rows) vm.runInContext('hvMed.rows=' + JSON.stringify(opt.rows) + ';', ctx);
  ctx.els = els;
  return ctx;
}

/* ════ B. 入居者マスタ ════ */
const RM = fs.readFileSync(path.join(ROOT, 'rm-hvmed.js'), 'utf8');
/* 入口のボタンと件数は rm-lazy.js が持ち、窓の部品はボタンを押した時に読まれる（2026-12-13）。ここでは入口の後に窓の部品を読んだ形で確かめる */
const LAZY = fs.readFileSync(path.join(ROOT, 'rm-lazy.js'), 'utf8');
function cls() { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; }
function rmHarness(opt) {
  opt = opt || {};
  const calls = [], handlers = {};
  const els = {};
  ['hvmOpen', 'mHvMed', 'mHvMedH', 'hvmBody', 'hvmAlert', 'hvmRows', 'sc-list', 'sc-edit', 'mBulk', 'sc-view'].forEach((id) => { els[id] = { id, hidden: true, textContent: '', innerHTML: '', value: '', classList: cls(), focus() {} }; });
  const rows = opt.rows || [{ visit_id: VID, resident_id: '20', resident_name: '見本 丁', visit_date: '2026-12-01', hospital_name: '見本医院',
    med_before: A + '\n' + B2, med_after: A + '\n' + B1 + '\n' + C, state: 'pending', rev: 1, handed_at: '2026-12-02T01:00:00Z', handed_by: 'clerk@example.test' }];
  const ctx = {
    console: undefined, Date, Promise, setTimeout,
    HvMedCalc: HV, devGen: 0, calls,
    document: {
      getElementById: (id) => els[id] || null,
      addEventListener: (ev, fn) => { const prev = handlers[ev]; handlers[ev] = prev ? (e) => { prev(e); fn(e); } : fn; },
      contains: () => true, activeElement: null,
    },
    getDeviceRole: () => opt.role || 'office',
    mcHasLogin_: () => opt.login !== false,
    msAuthLoad_: () => Promise.resolve(),
    mcNorm_: (s) => String(s || '').replace(/\s+/g, ''),
    mcNoWrite_: (m) => /不明なaction|認証エラー/.test(String(m || '')),
    rmErrWords_: () => '通信できませんでした', RM_SRV_OLD: '管理者に連絡してください',
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    toast: (m) => calls.push({ toast: m }), navEnter() {}, navLeave() {},
    rmAccessToken_: () => Promise.resolve(opt.noToken ? '' : 'jwt-example'),
    SUDialog: { confirm: (m) => { calls.push({ confirm: m }); if (opt.onConfirm) opt.onConfirm(ctx); return Promise.resolve(opt.answers ? opt.answers.shift() : true); } },
    apiGetRetry: (p) => { calls.push({ get: p }); return opt.get ? opt.get(p) : Promise.resolve({ record: { id: '20', name: '見本　丁', medsRegular: (opt.current != null ? opt.current : A + '\n' + B2) } }); },
    apiPostRaw: (b) => {
      calls.push({ post: JSON.parse(JSON.stringify(b)) });
      if (b.op === 'ping') return Promise.resolve({ ok: true, build: opt.oldServer ? '2026-11-01 反映記録' : '2026-12-05a 受診の結果' });
      return opt.apply ? opt.apply(b) : Promise.resolve({ ok: true });
    },
    HvMedAlert: opt.alert ? (opt.hal || HAL) : undefined,
    YakujoCalc: opt.alert ? YKC : undefined,
    yjYakka_: opt.yjDefer ? () => new Promise((res) => { opt.yjDefer.go = () => { ctx.MedsYakkaYJ = YJTEXT; res([]); }; }) : opt.yj ? () => { ctx.MedsYakkaYJ = YJTEXT; return Promise.resolve([]); } : (opt.yjFail ? () => Promise.reject(new Error('x')) : undefined),
    fullMap: null, curResident: null, refreshRoster() { calls.push({ roster: 1 }); }, yrAfterApply_() { calls.push({ yr: 1 }); }, openResident() {},
  };
  ctx.window = ctx;
  ctx.SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: 'ok', role: opt.acct || 'office', email: 'nurse@example.test' }),
    client: () => ({ rpc: (name, args) => {
      calls.push({ rpc: name, args: JSON.parse(JSON.stringify(args)) });
      if (opt.rpc) { const r = opt.rpc(name, args); if (r) return r; }
      if (name === 'hv_med_list') return Promise.resolve({ data: { ok: true, rows: ctx._rows, can_decide: opt.canDecide !== false } });
      if (name === 'hv_med_done') return Promise.resolve({ data: { ok: true, row: {} } });
      return Promise.resolve({ data: null });
    } }),
  };
  ctx._rows = rows;
  vm.createContext(ctx);
  vm.runInContext(LAZY, ctx);
  vm.runInContext(RM, ctx);
  const target = (attrs) => ({ id: attrs.id || '', getAttribute: (k) => (attrs[k] == null ? null : attrs[k]), hasAttribute: (k) => attrs[k] != null, closest() { return this; } });
  ctx.click = (attrs) => handlers.click({ target: target(attrs) });
  ctx.els = els; ctx.handlers = handlers;
  return ctx;
}
const posts = (h, op) => h.calls.filter((c) => c.post && c.post.op === op).map((c) => c.post);
const rpcs = (h, n) => h.calls.filter((c) => c.rpc === n);

(async () => {
  group('A1. 受診連絡: 渡す欄の出し方');
  {
    const h = hvHarness();
    const html = h.hvMedHtml_();
    t('まだ渡していない受診は「渡す」ボタンと渡す行を出す', /data-act="hvmed-send"/.test(html) && html.indexOf(C) > 0 && html.indexOf(B2) > 0 && /定期薬を書き換えません/.test(html), html);
    t('所見（空行の下）は渡す行に出さない', html.indexOf('架空の所見') < 0);
    vm.runInContext("hvMed={st:'none',rows:[]};", h);
    t('共通 DB にまだ無い時は「まだ使えません」でボタンなし', /まだ使えません/.test(h.hvMedHtml_()) && !/hvmed-send/.test(h.hvMedHtml_()));
    vm.runInContext("hvMed={st:'loading',rows:[]};", h);
    t('読み込み中はボタンなし', !/hvmed-send/.test(h.hvMedHtml_()));
  }
  {
    const ho = HV.handoff(BODY);
    const base = { visit_id: VID, med_before: ho.before, med_after: ho.after, handed_at: '2026-12-02T01:00:00Z', handed_by: 'clerk@example.test' };
    let h = hvHarness({ rows: [Object.assign({ state: 'pending' }, base)] });
    let html = h.hvMedHtml_();
    t('同じ内容で反映待ちならボタンを出さず、渡した人と日時を出す', /反映待ち/.test(html) && /clerk@example\.test/.test(html) && !/hvmed-send/.test(html), html);
    h = hvHarness({ rows: [Object.assign({ state: 'pending' }, base, { med_after: A })] });
    t('渡した後に直した時は「渡し直す」', /渡し直す/.test(h.hvMedHtml_()));
    h = hvHarness({ rows: [Object.assign({ state: 'applied', done_at: '2026-12-03T02:00:00Z', done_by: 'nurse@example.test' }, base, { med_after: A })] });
    html = h.hvMedHtml_();
    t('反映済みは反映した人を出し、渡し直させない', /反映済み/.test(html) && /nurse@example\.test/.test(html) && !/hvmed-send/.test(html), html);
    h = hvHarness({ rows: [Object.assign({ state: 'skipped', done_note: '受診連絡の書き間違い', done_at: '2026-12-03T02:00:00Z', done_by: 'nurse@example.test' }, base, { med_after: A })] });
    html = h.hvMedHtml_();
    t('見送りは理由を出し、直していれば渡し直せる', /見送り/.test(html) && /書き間違い/.test(html) && /渡し直す/.test(html), html);
  }

  group('A2. 受診連絡: 渡す');
  {
    const h = hvHarness({ dirty: true, draft: { id: null } });
    await h.hvMedSend_(); await tick();
    const i = h.calls.findIndex((c) => c.save), j = h.calls.findIndex((c) => c.confirm), k = h.calls.findIndex((c) => c.rpc === 'hv_med_handoff');
    t('保存していなければ先に保存し、確かめてから渡す', i >= 0 && j > i && k > j, h.calls);
    const a = h.calls[k] && h.calls[k].args;
    t('渡すのは受診の番号と受診前・受診後の塊だけ', a && a.p_id === VID && a.p_before === A + '\n' + B2 && a.p_after === A + '\n' + B1 + '\n' + C && Object.keys(a).length === 3, a);
    t('確かめの文に「定期薬はまだ書き換えません」', /定期薬はまだ書き換えません/.test(h.calls[j].confirm));
    t('渡した後に一覧を読み直す', h.calls.slice(k).some((c) => c.rpc === 'hv_med_list'));
    t('入居者マスタの受け口（medCand）へは何も送らない', !H.match(/hvMedSend_[\s\S]*?action:'medCand'/) || fnSrc(H, 'hvMedSend_').indexOf('medCand') < 0);
  }
  {
    const h = hvHarness({ answers: [false] });
    await h.hvMedSend_(); await tick();
    t('確かめで「いいえ」なら渡さない', rpcs(h, 'hv_med_handoff').length === 0);
  }
  {
    const h = hvHarness({ dirty: true, saveFail: true });
    await h.hvMedSend_(); await tick();
    t('保存できなければ渡さない', rpcs(h, 'hv_med_handoff').length === 0);
  }
  {
    const h = hvHarness({ draft: { result_body: '所見だけ' } });
    await h.hvMedSend_(); await tick();
    t('受診前・受診後の欄が無ければ渡さず理由を出す', rpcs(h, 'hv_med_handoff').length === 0 && h.calls.some((c) => /受診後/.test(c.msg || '')));
  }
  {
    const h = hvHarness({ rpc: (n) => Promise.resolve(n === 'hv_med_handoff' ? { ok: false, error: 'applied' } : { ok: true, rows: [] }) });
    await h.hvMedSend_(); await tick();
    t('反映済みの受診は「渡し直せません」と出す', h.calls.some((c) => /反映済み/.test(c.msg || '')));
  }
  {
    const h = hvHarness({ dirty: true });
    h.save_ = () => { h.gen++; return Promise.resolve(true); };
    await h.hvMedSend_(); await tick();
    t('保存の間に別の方へ移ったら渡さない', rpcs(h, 'hv_med_handoff').length === 0);
  }

  group('B1. 入居者マスタ: 入口');
  {
    const h = rmHarness({ role: 'field' });
    h.RmHvMed.gate(); await tick();
    t('現場の端末では出さず、共通 DB も読まない', h.els.hvmOpen.hidden === true && rpcs(h, 'hv_med_list').length === 0);
  }
  {
    const h = rmHarness({ acct: 'field' });
    h.RmHvMed.gate(); await tick();
    t('現場のアカウントでは出さない', h.els.hvmOpen.hidden === true && rpcs(h, 'hv_med_list').length === 0);
  }
  {
    const h = rmHarness({ login: false });
    h.RmHvMed.gate(); await tick();
    t('ログインしていなければ出さない', h.els.hvmOpen.hidden === true && rpcs(h, 'hv_med_list').length === 0);
  }
  {
    const h = rmHarness();
    h.RmHvMed.gate(); await tick();
    t('事務所のアカウントで反映待ちがあれば件数つきで出す', h.els.hvmOpen.hidden === false && /反映待ち 1/.test(h.els.hvmOpen.textContent), h.els.hvmOpen.textContent);
    h._rows = [];
    h.RmHvMed.gate(); await tick();
    t('反映待ちが無ければ出さない', h.els.hvmOpen.hidden === true);
  }
  {
    const h = rmHarness({ rpc: (n) => (n === 'hv_med_list' ? Promise.resolve({ error: { code: 'PGRST202' } }) : null) });
    h.RmHvMed.gate(); await tick();
    t('共通 DB にまだ無い時は出さない', h.els.hvmOpen.hidden === true);
  }

  group('B2. 入居者マスタ: 確かめて反映');
  {
    const h = rmHarness();
    h.click({ id: 'hvmOpen' }); await tick();
    t('開くと一覧を読み、受け口の版を確かめる', rpcs(h, 'hv_med_list').length === 1 && posts(h, 'ping').length === 1 && /見本医院/.test(h.els.hvmBody.innerHTML));
    h.click({ 'data-hvm-pick': VID }); await tick();
    t('開いた候補は今の定期薬を読み、直し案を出す（まだ書かない）', h.calls.some((c) => c.get && c.get.action === 'getResident' && c.get.id === '20') && posts(h, 'apply').length === 0 && /hvmAfter/.test(h.els.hvmBody.innerHTML));
    t('直し案は今の定期薬から作る（量の変更・足す）', h.els.hvmBody.innerHTML.indexOf(B1) > 0 && h.els.hvmBody.innerHTML.indexOf(C) > 0);
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    const p = posts(h, 'apply')[0];
    t('押して確かめた後だけ、同じ受け口へ送る（srcKind 受診・証明つき）', p && p.action === 'medCand' && p.srcKind === '受診' && p.accessToken === 'jwt-example' && p.id === '20', p);
    t('送る前後の定期薬・記録の行・印', p && p.before === A + '\n' + B2 && p.after === A + '\n' + B1 + '\n' + C && /^変える｜/m.test(p.docRows) && /^足す｜/m.test(p.docRows) && p.srcKey === HV.srcOf(h._rows[0]).key && p.srcDate === '2026-12-01', p);
    t('記録の本文に氏名・薬を入れない', p && p.srcText.indexOf('見本 丁') < 0 && p.srcText.indexOf('見本A錠') < 0, p && p.srcText);
    const d = rpcs(h, 'hv_med_done')[0];
    t('反映できたら共通 DB に「反映済み」と印を残す', d && d.args.p_state === 'applied' && d.args.p_key === p.srcKey && d.args.p_id === VID, d);
    t('見直しの数を読み直す', h.calls.some((c) => c.yr));
  }
  {
    const h = rmHarness({ answers: [false] });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('確かめで「いいえ」なら送らない', posts(h, 'apply').length === 0);
  }
  {
    const h = rmHarness({ current: A + '\n見本B錠10mg 2錠 朝夕食後\n見本D錠 1錠' });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    t('受診前と今の定期薬が違えば ⚠ を出す', /⚠/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ get: () => Promise.resolve({ record: { id: '20', name: '別の 方', medsRegular: A } }) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('名前が合わなければ読まず、反映もしない', /名前が合いません/.test(h.els.hvmBody.innerHTML) && posts(h, 'apply').length === 0);
  }
  {
    const h = rmHarness({ canDecide: false });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    t('許されていない方には反映・見送りを押させない', /data-hvm="apply" disabled/.test(h.els.hvmBody.innerHTML) && !/data-hvm="skip"/.test(h.els.hvmBody.innerHTML) && /薬の見直し/.test(h.els.hvmBody.innerHTML));
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('押されても送らない', posts(h, 'apply').length === 0);
  }
  {
    const h = rmHarness({ oldServer: true });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('受け口が古い版なら反映させない', posts(h, 'apply').length === 0 && /まだ反映できません/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ noToken: true });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('ログインの証明が取れなければ送らない', posts(h, 'apply').length === 0 && /ログインし直して/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ onConfirm: (c) => { c.devGen++; } });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('確かめの間に端末の用途が変わったら送らない', posts(h, 'apply').length === 0);
  }
  {
    let n = 0;
    const h = rmHarness({ apply: () => Promise.resolve(n++ ? { ok: false, already: '反映' } : { ok: true }),
      rpc: (name) => (name === 'hv_med_done' && !h2done++ ? Promise.resolve({ error: { message: 'network' } }) : null) });
    let h2done = 0;
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('定期薬を書いた後に記録を残せなければ、書いたことと押し直しを知らせる', /定期薬は書き換えました/.test(h.els.hvmBody.innerHTML) && /もう一度「反映」/.test(h.els.hvmBody.innerHTML), h.els.hvmBody.innerHTML.slice(0, 300));
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    const ds = rpcs(h, 'hv_med_done');
    t('押し直すと受け口は二重に書かず（already）、記録だけを残し直す', posts(h, 'apply').length === 2 && ds.length === 2 && ds[1].args.p_state === 'applied');
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, conflict: true }) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('見比べている間に定期薬が変わったら記録を残さず、読み直す', rpcs(h, 'hv_med_done').length === 0 && h.calls.filter((c) => c.get).length === 2 && /定期薬が変わりました/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, denied: true, error: '許されていません（1文字も書いていません）' }) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('受け口が断ったら記録を残さず、理由を出す', rpcs(h, 'hv_med_done').length === 0 && /許されていません/.test(h.els.hvmBody.innerHTML));
  }

  group('B3. 入居者マスタ: 見送り');
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, error: '直し案が今の定期薬と同じです（1文字も書いていません）' }) });
    h.els.hvmWhy = { value: '' }; h.els.hvmWhyMore = { value: '' };
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'skip' }); await tick();
    t('理由を選ばなければ残さない', rpcs(h, 'hv_med_done').length === 0 && /理由を選んで/.test(h.els.hvmBody.innerHTML));
    h.els.hvmWhy.value = 'そのほか';
    h.click({ 'data-hvm': 'skip' }); await tick();
    t('「そのほか」は補足が要る', rpcs(h, 'hv_med_done').length === 0);
    h.els.hvmWhy.value = '受診連絡の書き間違い'; h.els.hvmWhyMore.value = '架空の補足';
    h.click({ 'data-hvm': 'skip' }); await tick();
    const d = rpcs(h, 'hv_med_done')[0];
    const ap = posts(h, 'apply');
    t('見送りは理由つきで共通 DB に残し、定期薬を変える送り方はしない（反映済みかの問い合わせ＝受診前と同じ文を1回だけ・反証レビュー3回目で仕様を変えた）', d && d.args.p_state === 'skipped' && d.args.p_note === '受診連絡の書き間違い：架空の補足' && ap.length === 1 && ap[0].after === ap[0].before && ap[0].docRows === '（変更なし）' && ap[0].srcKind === '受診', { d, ap });
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, already: '反映' }) });
    h.els.hvmWhy = { value: 'ほかの記録で反映済み' }; h.els.hvmWhyMore = { value: '' };
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'skip' }); await tick(12);
    const ds = rpcs(h, 'hv_med_done');
    t('開き直した候補が反映済みなら、見送りにせず「反映済み」と残す', ds.length === 1 && ds[0].args.p_state === 'applied' && h.calls.some((c) => c.toast && /既に定期薬へ反映されていました/.test(c.toast)), ds);
  }
  {
    const h = rmHarness({ apply: () => Promise.reject(new Error('network')) });
    h.els.hvmWhy = { value: '受診連絡の書き間違い' }; h.els.hvmWhyMore = { value: '' };
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'skip' }); await tick(12);
    t('反映済みかを確かめられない時は見送りを残さない', rpcs(h, 'hv_med_done').length === 0 && /確かめられませんでした/.test(h.els.hvmBody.innerHTML));
  }

  group('B5. 入居者マスタ: 開いている間の変わり目（反証レビュー 2026-12-05）');
  const listFor = (h, f) => (name, args) => (name === 'hv_med_list' && args.p_resident === '20' ? Promise.resolve({ data: { ok: true, rows: [f(Object.assign({}, h._rows[0]))], can_decide: true } }) : null);
  {
    const h = rmHarness();
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('送る直前にこの方の候補を読み直す', rpcs(h, 'hv_med_list').some((c) => c.args.p_resident === '20'));
    const d = rpcs(h, 'hv_med_done')[0];
    t('反映済みの印には見比べた候補の版を添える', d && d.args.p_rev === 1, d);
  }
  for (const [name, f, re] of [
    ['渡し直された（版が違う）', (r) => Object.assign(r, { rev: 2, med_after: A }), /渡し直されました/],
    ['受診を取り消した', (r) => Object.assign(r, { cancelled: true }), /取り消されました/],
    ['ほかの方が既に見送りにした', (r) => Object.assign(r, { state: 'skipped' }), /見送り/],
  ]) {
    let h; h = rmHarness({ rpc: (n, a) => listFor(h, f)(n, a) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t(name + '時は定期薬を送らず、記録も残さない', posts(h, 'apply').length === 0 && rpcs(h, 'hv_med_done').length === 0 && re.test(h.els.hvmBody.innerHTML), h.els.hvmBody.innerHTML.slice(0, 200));
  }
  {
    let h; h = rmHarness({ rpc: (n) => (n === 'hv_med_list' && h && h._phase ? Promise.resolve({ error: { message: 'network' } }) : null) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h._phase = 1;
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('候補を読み直せなければ送らない', posts(h, 'apply').length === 0 && /確かめられませんでした/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, error: '直し案が今の定期薬と同じです（1文字も書いていません）' }), rpc: (n) => (n === 'hv_med_done' ? Promise.resolve({ data: { ok: false, error: 'stale' } }) : null) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'skip' }); await tick();
    h.els.hvmWhy = { value: '医師に確認中' }; h.els.hvmWhyMore = { value: '' };
    h.click({ 'data-hvm': 'skip' }); await tick(6);
    t('共通 DB が版の違い（stale）で断ったら、開き直しを知らせる', /渡し直されました/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, error: '混み合っています。少し待ってもう一度押してください' }) });
    h.els.hvmWhy = { value: '医師に確認中' }; h.els.hvmWhyMore = { value: '' };
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'skip' }); await tick(12);
    t('反映済みかを確かめる前の断り（混み合い）では見送りを残さない', rpcs(h, 'hv_med_done').length === 0 && /確かめられませんでした/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: true }) });
    h.els.hvmWhy = { value: '医師に確認中' }; h.els.hvmWhyMore = { value: '' };
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'skip' }); await tick(12);
    t('問い合わせの答えが確かめた形でない時は見送りを残さない', rpcs(h, 'hv_med_done').length === 0);
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, error: '混み合っています' }) });
    h.els.hvmWhy = { value: '受診連絡の書き間違い' }; h.els.hvmWhyMore = { value: '架空の補足' };
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'skip' }); await tick(12);
    const html = h.els.hvmBody.innerHTML;
    t('描き直しても選んだ理由と補足を消さない', /<option selected>受診連絡の書き間違い<\/option>/.test(html) && /value="架空の補足"/.test(html));
  }
  {
    const h = rmHarness({ current: A + '\n' + B1 + '\n' + C, apply: (b) => Promise.resolve({ ok: false, already: '反映' }) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    const p = posts(h, 'apply')[0], d = rpcs(h, 'hv_med_done')[0];
    t('定期薬が直し案と同じ時は、中身を変えずに受け口へ問い合わせる（書く中身なし）', p && p.after === p.before && p.docRows === '（変更なし）' && p.srcKey === HV.srcOf(h._rows[0]).key, p);
    t('既に反映していた（定期薬を書いた後に記録を残せなかった）なら、記録だけを残し直す', d && d.args.p_state === 'applied', d);
  }
  {
    const h = rmHarness({ current: A + '\n' + B1 + '\n' + C, apply: () => Promise.resolve({ ok: false, error: '直し案が今の定期薬と同じです（1文字も書いていません）' }) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('反映していなかったなら記録を残さず、見送りを勧める', rpcs(h, 'hv_med_done').length === 0 && /見送る/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ answers: [false] });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.handlers.input({ target: { id: 'hvmAfter', value: A } });
    const n0 = rpcs(h, 'hv_med_list').length;
    h.click({ id: 'hvmReload' }); await tick();
    t('直し案を直した後の「読み直す」は確かめ、「いいえ」なら直した所を残す', h.calls.some((c) => c.confirm && /読み直します/.test(c.confirm)) && rpcs(h, 'hv_med_list').length === n0 && /hvmAfter/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ get: () => Promise.resolve({ record: { id: '20', name: '別の 方', medsRegular: A } }) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    t('名前が合わず定期薬を読めない候補も、理由を残して見送れる', /名前が合いません/.test(h.els.hvmBody.innerHTML) && /data-hvm="skip"/.test(h.els.hvmBody.innerHTML));
  }
  {
    const h = rmHarness({ apply: () => Promise.resolve({ ok: false, unknown: true }) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('反映できたか分からない時は見送りを出さない（書いたかもしれない候補を見送りにしない）', !/data-hvm="skip"/.test(h.els.hvmBody.innerHTML) && /確かめられませんでした/.test(h.els.hvmBody.innerHTML));
  }

  {
    const h = rmHarness({ rpc: (n) => (n === 'hv_med_done' ? Promise.resolve({ error: { message: 'network' } }) : null) });
    h.els.hvmWhy = { value: '医師に確認中' }; h.els.hvmWhyMore = { value: '' };
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    t('定期薬を書いた後に記録を残せなかった候補には「見送る」を出さない', /定期薬は書き換えました/.test(h.els.hvmBody.innerHTML) && !/data-hvm="skip"/.test(h.els.hvmBody.innerHTML));
    const n0 = rpcs(h, 'hv_med_done').length;
    h.click({ 'data-hvm': 'skip' }); await tick(6);
    t('押されても見送りを残さない', rpcs(h, 'hv_med_done').length === n0);
  }
  {
    const h = rmHarness({ rpc: (n) => (n === 'hv_med_done' ? Promise.resolve({ data: { ok: false, error: 'stale' } }) : null) });
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    const b = h.els.hvmBody.innerHTML;
    t('書いた後に渡し直されて記録を断られたら、押し直しを勧めず見比べを頼む', /定期薬は書き換えました/.test(b) && /渡し直された/.test(b) && !/もう一度「反映」を押すと/.test(b) && !/data-hvm="apply"/.test(b) && !/data-hvm="skip"/.test(b), b.slice(0, 300));
  }

  {
    const h = rmHarness();
    h.click({ id: 'hvmOpen' }); await tick();
    h.els.mHvMed.contains = () => true;
    t('窓を開いている', h.els.mHvMed.classList.contains('on'));
    h.handlers.keydown({ key: 'Enter', target: {} }); await tick();
    t('Esc 以外では閉じない', h.els.mHvMed.classList.contains('on'));
    h.handlers.keydown({ key: 'Escape', target: {} }); await tick();
    t('Esc で窓を閉じる（ほかの窓とそろえる）', !h.els.mHvMed.classList.contains('on'));
  }

  group('B6. 知らせの印（重なり・飲み合わせ・腎機能・2026-12-07）');
  {
    const W = 'ワーファリン錠1mg 1錠 朝食後', L = 'ロキソニン錠60mg 3錠 毎食後';
    const row = { visit_id: VID, resident_id: '20', resident_name: '見本 丁', visit_date: '2026-12-01', hospital_name: '見本医院',
      med_before: A, med_after: A + '\n' + L, state: 'pending', rev: 1, handed_at: '2026-12-02T01:00:00Z', handed_by: 'clerk@example.test' };
    const run = async (o) => {
      const h = rmHarness(Object.assign({ rows: [Object.assign({}, row)], current: A + '\n' + W }, o));
      h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick(12);
      return h;
    };
    const h = await run({ alert: true, yj: true });
    const body = h.els.hvmBody.innerHTML;
    t('新しく入る行に飲み合わせの印と、元・確かめた日・添付文書へのつなぎを出す', /hvmAlert/.test(body) && /飲み合わせ/.test(body) && body.indexOf(L) > 0 &&
      /元：添付文書（PMDA）・ワーファリン錠 添付文書 10\.2 併用注意/.test(body) && /確かめた日 2026-12-07/.test(body) && /href="https:\/\/www\.pmda\.go\.jp\/[^"]+" target="_blank" rel="noopener noreferrer"/.test(body), body.slice(0, 600));
    t('知らせだけ・決めるのは看護職・薬剤師・印が無くても安全とは限らない、を出す', /看護職・薬剤師が決めて/.test(body) && /印が無いことは、重なりや飲み合わせが無いことを意味しません/.test(body) && /腎機能の値は見ていません/.test(body));
    t('印があっても反映・見送りのボタンは止めない', /data-hvm="apply">/.test(body) && /data-hvm="skip"/.test(body));
    h.click({ 'data-hvm': 'apply' }); await tick(12);
    const p1 = posts(h, 'apply')[0];
    const h0 = await run({});
    const noPart = /印の部品を読み込めませんでした/.test(h0.els.hvmBody.innerHTML);
    h0.click({ 'data-hvm': 'apply' }); await tick(12);
    const p0 = posts(h0, 'apply')[0];
    t('印は送る中身（定期薬・記録の行・印 srcKey）を変えない', p1 && p0 && JSON.stringify(p1) === JSON.stringify(p0), [p1, p0]);
    t('確かめの窓に印の件数を添える（文だけ）', h.calls.some((c) => c.confirm && /知らせの印 1件/.test(c.confirm)));
    t('印の部品が無い画面では「印は出ていません」と出し、ほかは今までどおり', noPart && !!p0);
    const h2 = await run({ alert: true, yjFail: true });
    t('薬価基準の一覧が読めない時は、名前だけで調べたと出す（印は名前で出る）', /名前だけで調べました/.test(h2.els.hvmBody.innerHTML) && /飲み合わせ/.test(h2.els.hvmBody.innerHTML));
    const h3 = await run({ alert: true, yj: true });
    h3.handlers.input({ target: { id: 'hvmAfter', value: A + '\n' + W } });
    /* 印を作る部品が例外を出しても、窓と反映のボタンは今までどおり */
    const h4 = await run({ alert: true, yj: true, hal: Object.assign({}, HAL, { alerts: () => { throw new Error('x'); } }) });
    t('印の部品が例外を出しても「印を作れませんでした」と出し、反映のボタンは残る', /印を作れませんでした/.test(h4.els.hvmBody.innerHTML) && /data-hvm="apply">/.test(h4.els.hvmBody.innerHTML), h4.els.hvmBody.innerHTML.slice(0, 400));
    /* 危ない文字の入った行（架空）: 文は esc を通る */
    const X = 'ロキソニン<img src=x onerror=alert(1)>錠 1錠';
    const h5 = await run({ alert: true, yj: true, rows: [Object.assign({}, row, { med_after: A + '\n' + X })] });
    t('印の箱に危ない文字をそのまま入れない（esc を通る）', !/<img/.test(h5.els.hvmBody.innerHTML) && /&lt;img/.test(h5.els.hvmBody.innerHTML) && /飲み合わせ/.test(h5.els.hvmBody.innerHTML));
    /* 一覧の読み込みを待つ間に窓を閉じても、古い描き直しが窓を描かない */
    const D = {};
    const h6 = rmHarness({ rows: [Object.assign({}, row)], current: A + '\n' + W, alert: true, yjDefer: D });
    h6.click({ id: 'hvmOpen' }); await tick(); h6.click({ 'data-hvm-pick': VID }); await tick(12);
    const waiting = /読んでいます/.test(h6.els.hvmBody.innerHTML);
    h6.RmHvMed.close(true); await tick();
    D.go && D.go(); await tick(12);
    t('一覧の読み込みを待つ間に窓を閉じると、届いた後も窓は閉じたまま・中身を描かない', waiting && !h6.els.mHvMed.classList.contains('on') && !/hvmAlert/.test(h6.els.hvmBody.innerHTML), h6.els.hvmBody.innerHTML.slice(0, 200));
    t('直し案を直すと印の箱だけを描き直す（直し案から消した行には付けない）', /新しく入る行はありません/.test(h3.els.hvmAlert.innerHTML) && !/hvm-al-k/.test(h3.els.hvmAlert.innerHTML), h3.els.hvmAlert.innerHTML);
  }

  group('B7. 候補の横の知らせの印と、3日以上の確定待ち（2026-12-14 本人指示）');
  {
    const W = 'ワーファリン錠1mg 1錠 朝食後', L = 'ロキソニン錠60mg 3錠 毎食後';
    const old = new Date(Date.now() - 5 * 86400000).toISOString(), fresh = new Date(Date.now() - 3600000).toISOString();
    const row = { visit_id: VID, resident_id: '20', resident_name: '見本 丁', visit_date: '2026-12-01', hospital_name: '見本医院',
      med_before: A, med_after: A + '\n' + L, state: 'pending', rev: 1, handed_at: old, handed_by: 'clerk@example.test' };
    const row2 = Object.assign({}, row, { visit_id: '00000000-0000-4000-8000-00000000b702', handed_at: fresh });
    const h = rmHarness({ rows: [Object.assign({}, row), row2], current: A + '\n' + W, alert: true, yj: true });
    h.click({ id: 'hvmOpen' }); await tick(12);
    const list = h.els.hvmBody.innerHTML;
    t('一覧に「確定待ち」の列を出し、渡してから3日以上は ⚠ と日数', /<th>確定待ち<\/th>/.test(list) && /⚠ 5日（3日以上）/.test(list) && /<td>0日<\/td>/.test(list), list.slice(0, 900));
    t('入口のボタンに「うち3日以上」の数を足す', /反映待ち 2・うち3日以上 1/.test(h.els.hvmOpen.textContent), h.els.hvmOpen.textContent);
    h.click({ 'data-hvm-pick': VID }); await tick(12);
    const rows = (/<div id="hvmRows">([\s\S]*?)<\/table><\/div><\/div>/.exec(h.els.hvmBody.innerHTML) || [])[1] || '';
    const lrow = rows.split('<tr').filter((r) => r.indexOf(L) >= 0)[0] || '';
    t('候補の表に「知らせ」の列を出し、新しく入る行の横に飲み合わせの印と相手の薬を出す', /<th>知らせ<\/th>/.test(rows) && /hvm-al-k">飲み合わせ<\/span> 「ワーファリン錠1mg 1錠 朝食後」と/.test(lrow), lrow);
    {
      /* 反証レビュー 2026-12-14: 前の確かめは印の無い行が1つも無く、空の並びで合格していた。中止の行（印の無い行）を必ず1つ持つ材料で見る */
      const S0 = 'ミホン散1g 1包 朝食後';
      const h5 = rmHarness({ rows: [Object.assign({}, row, { med_before: A + '\n' + S0, med_after: A + '\n' + L })], current: A + '\n' + S0 + '\n' + W, alert: true, yj: true });
      h5.click({ id: 'hvmOpen' }); await tick(); h5.click({ 'data-hvm-pick': VID }); await tick(12);
      const r5 = h5.els.hvmRows.innerHTML.split('<tr').filter((r) => /<td>/.test(r));
      const other = r5.filter((r) => r.indexOf(L) < 0);
      t('印の無い行（中止の行）の知らせの欄は空で、印のある行だけに印が付く', other.length >= 1 && other.every((r) => /<td><\/td><\/tr>$/.test(r.trim())) && r5.some((r) => r.indexOf(L) >= 0 && /hvm-al-k/.test(r)), r5.join('|').slice(0, 900));
    }
    /* 反証レビュー 2026-12-14: 直し案で量だけ直すと文が変わり、行の横の印が消えていた。名前（規格の前まで）で当てる */
    h.handlers.input({ target: { id: 'hvmAfter', value: A + '\n' + W + '\n' + 'ロキソニン錠60mg 2錠 毎食後' } });
    const lrow2 = h.els.hvmRows.innerHTML.split('<tr').filter((r) => r.indexOf(L) >= 0)[0] || '';
    t('直し案で量だけ直しても、候補の行の横の飲み合わせの印は残る', /hvm-al-k">飲み合わせ<\/span> 「ワーファリン錠1mg 1錠 朝食後」と/.test(lrow2), lrow2);
    h.handlers.input({ target: { id: 'hvmAfter', value: A + '\n' + W } });
    t('直し案を直すと行の横の印も同じ時に描き直す（直し案から消した行には付けない）', !/hvm-al-k/.test(h.els.hvmRows.innerHTML) && /<th>知らせ<\/th>/.test(h.els.hvmRows.innerHTML), h.els.hvmRows.innerHTML.slice(0, 400));
    const X = 'ロキソニン<img src=x onerror=alert(1)>錠 1錠';
    const h2 = rmHarness({ rows: [Object.assign({}, row, { med_after: A + '\n' + X })], current: A + '\n' + W, alert: true, yj: true });
    h2.click({ id: 'hvmOpen' }); await tick(); h2.click({ 'data-hvm-pick': VID }); await tick(12);
    t('行の横の印に危ない文字をそのまま入れない（esc を通る）', !/<img/.test(h2.els.hvmBody.innerHTML) && /&lt;img/.test(h2.els.hvmBody.innerHTML));
    {
      /* 反証レビュー 2026-12-14: 上は危ない文字が行の文の側にあり、行の横の印（相手の薬）の esc を外しても合格していた。相手の薬の側に入れて、行の横の欄そのものを見る */
      const WX = 'ワーファリン錠1mg 1錠 朝食後<img src=x onerror=alert(1)>';
      const h6 = rmHarness({ rows: [Object.assign({}, row)], current: A + '\n' + WX, alert: true, yj: true });
      h6.click({ id: 'hvmOpen' }); await tick(); h6.click({ 'data-hvm-pick': VID }); await tick(12);
      const c6 = (h6.els.hvmRows.innerHTML.split('<tr').filter((r) => r.indexOf(L) >= 0)[0] || '').split('<td>').pop();
      t('行の横の印の相手の薬も esc を通る（危ない文字を欄にそのまま入れない）', /hvm-al-k/.test(c6) && /&lt;img/.test(c6) && !/<img/.test(c6), c6);
    }
    const h3 = rmHarness({ rows: [Object.assign({}, row)], current: A + '\n' + W });
    h3.click({ id: 'hvmOpen' }); await tick(); h3.click({ 'data-hvm-pick': VID }); await tick(12);
    t('印の部品が無い時も表は出て、知らせの欄は空・反映のボタンは残る', /<th>知らせ<\/th>/.test(h3.els.hvmBody.innerHTML) && !/hvm-al-k/.test(h3.els.hvmBody.innerHTML.split('hvmRows')[1] || '') && /data-hvm="apply">/.test(h3.els.hvmBody.innerHTML));
    const LZ = fs.readFileSync(path.join(ROOT, 'rm-lazy.js'), 'utf8');
    const ctx = { window: {}, document: { addEventListener() {}, getElementById() { return null; } } }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(LZ, ctx);
    const now = Date.parse('2026-12-14T12:00:00Z'), S = ctx.RmLazy.staleOf;
    t('3日以上の数え方は72時間（ちょうど72時間は数え、71時間は数えない・時刻を読めない行は数えない）',
      S([{ handed_at: '2026-12-11T12:00:00Z' }, { handed_at: '2026-12-11T13:00:00Z' }, { handed_at: 'x' }, {}, null], now) === 1 && S(null, now) === 0);
  }

  group('B4. 端末に残さない・捨てる');
  {
    const code = RM.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    t('rm-hvmed.js は端末に保存しない', !/localStorage|sessionStorage|indexedDB/.test(code));
    t('console を使わない', !/console\./.test(code));
    const h = rmHarness();
    h.click({ id: 'hvmOpen' }); await tick(); h.click({ 'data-hvm-pick': VID }); await tick();
    h.RmHvMed.purge();
    t('用途が変わった時は窓と中身を捨てる', h.els.hvmBody.innerHTML === '' && !h.els.mHvMed.classList.contains('on') && h.els.hvmOpen.hidden === true);
  }
  {
    const RMJ = require('../master-page.cjs').masterJs();   /* 部品をつないだ1本（2026-12-12 に分けた） */
    const RMH = fs.readFileSync(path.join(ROOT, 'resident-master.html'), 'utf8');
    t('入居者マスタは起動で入口を確かめ、現場へ変わった時に捨て、戻るで閉じる', /RmHvMed\.gate\(\)/.test(RMJ) && /RmHvMed\.purge\(\)/.test(RMJ) && /RmHvMed\.close\(true\)/.test(RMJ));
    /* 2026-12-13 から窓の部品はボタンを押した時に rm-lazy.js が読む（hv-med-calc.js を読み終えてから rm-hvmed.js）。rm-lazy.js は画面の部品の後 */
    const LZ = fs.readFileSync(path.join(ROOT, 'rm-lazy.js'), 'utf8');
    const hvLine = (/hvmed: \{ deps: \[([^\]]*)\], main: '([^']*)'/.exec(LZ) || []);
    t('部品は入居者マスタの画面の部品（最後の resident-master-boot.js）の後に読む', RMH.indexOf('src="resident-master-boot.js') >= 0 && RMH.indexOf('src="resident-master-boot.js') < RMH.indexOf('src="rm-lazy.js') && /'hv-med-calc\.js\?v=/.test(hvLine[1] || '') && /^rm-hvmed\.js\?v=/.test(hvLine[2] || ''));
    t('窓の部品は開いた直後には読まない（画面の札に無い）', RMH.indexOf('src="rm-hvmed.js') < 0 && RMH.indexOf('src="hv-med-calc.js') < 0 && RMH.indexOf('src="hv-med-alert.js') < 0);
  }

  t('窓に注意の表の全体を、閉じた折りたたみ（details）でエスケープして出す', /typeof AL\.tableRows === 'function'\) h \+= '<details class="hvm-al-all"><summary>注意の表を全部見る<\/summary>/.test(RM) && /esc\(r\.what\)/.test(RM) && !/<details class="hvm-al-all" open/.test(RM));
/* 2026-12-09 本人指示: 窓に表の版・確かめた日・確かめた人の1行を出す。前の版の部品では出さない */
t('窓に注意の表の1行（reviewLine）をエスケープして出し、確かめた記録（0194）を読めた時はそれを渡す', /typeof AL\.reviewLine === 'function'\) h \+= '<p class="yr-note hvm-al-src">' \+ esc\(st && st\.alRevNg \? '注意の表：版 ' \+ AL\.VERSION \+ '・確かめた記録を読めませんでした' : AL\.reviewLine\(st && st\.alRev !== undefined \? st\.alRev : undefined\)\)/.test(RM));
t('確かめた記録は窓を開いた時に hv_alert_review_get で読み、メモリ（st）だけに置く', /function loadAlRev\(\)[\s\S]{0,200}rpc\('hv_alert_review_get', \{ p_version: AL\.VERSION \}\)[\s\S]{0,400}S\.alRev = l \|\| o/.test(RM) && !/localStorage[^\n]*alRev|sessionStorage[^\n]*alRev/.test(RM));

say('\n合計: ' + pass + ' 通過 / ' + fail + ' 失敗');
  process.exit(fail ? 1 : 0);
})();
