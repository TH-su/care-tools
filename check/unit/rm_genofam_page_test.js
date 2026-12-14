/* 入居者マスタ：家族構成図からの家族の人の「直しの候補」を確かめてから反映する窓（rm-genofam.js・2026-12-12 本人指示）の試験
   実行: node check/unit/rm_genofam_page_test.js
   守ること:
     A. 入口: 事務所の端末で事務所・管理者としてログインしている時だけ、共通 DB に反映待ちを聞いてボタンを出す。
        現場の端末・ログインしていない・現場のアカウントでは聞かない・出さない
     B. 窓: 一覧の氏名はエスケープして出す。1件を開くと家族の欄（family）だけを読み、当てられない件は初めから✔を外す
     C. 反映: 確かめの窓のあと、候補を読み直し（版が同じ・反映待ち）→ 家族の欄を読み直し → ✔の件だけ当てて savePartial の family で書く
        → 読み直して書いた内容と同じ時だけ geno_fam_done（applied・件数・版）。自動では書かない（確かめで「いいえ」なら何も書かない）
        当てない行・住所などほかの項目はそのまま。編集画面を開いている間・送り直された候補・読み直しが違う時は印を残さない
     D. 見送り: 理由が無ければ送らない。理由（＋補足）を geno_fam_done（skipped）で残し、家族の欄は書かない
     E. 端末の用途が変わった（devGen）後に届いた答えは捨てる
   ★データはすべて架空（見本の氏名・000 で始まる番号）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const GFC = require(path.join(ROOT, 'geno-fam-calc.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'rm-genofam.js'), 'utf8');
/* 入口のボタンと件数は rm-lazy.js が持ち、窓の部品はボタンを押した時に読まれる（2026-12-13）。ここでは入口の後に窓の部品を読んだ形で確かめる */
const LAZY = fs.readFileSync(path.join(ROOT, 'rm-lazy.js'), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 500) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }
const tick = async (n) => { for (let i = 0; i < (n || 12); i++) await new Promise((r) => setImmediate(r)); };

const RID = 'T901';
const PID = '00000000-0000-4000-8000-000000000001';
const FAMILY0 = () => [
  { name: '架空 乙', relation: '長男', phone: '000-0000-0001', address: '見本の住所1', kp: true, emergency: '1' },
  { name: '架空 丙', relation: '長女', phone: '000-0000-0002', address: '見本の住所2', kp: false },
  { name: '架空 丁', relation: '次男', phone: '', kp: false },
];
const P = (o) => Object.assign({ name: '', relation: '', phone: '', kp: false }, o);
const ITEMS = [
  { before: P({ name: '架空 丙', relation: '長女', phone: '000-0000-0002' }), after: P({ name: '架空 丙改', relation: '長女', phone: '000-0000-0009', kp: true }) },
  { before: P({ name: '架空 丁', relation: '三男' }), after: P({ name: '架空 丁', relation: '四男' }) },   // 入居者マスタが先に直っている（今は次男）
];
const ROW = (o) => Object.assign({ id: PID, resident_id: RID, resident_name: '架空 甲', state: 'pending', items: ITEMS, sent_at: '2026-12-12T01:00:00Z', sent_by: '見本の書き手', rev: 2 }, o || {});

function cls() { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c)) }; }
function harness(opt) {
  opt = opt || {};
  const calls = [], handlers = {};
  const els = {};
  ['gfmOpen', 'mGenoFam', 'mGenoFamH', 'gfmBody', 'gfmReload', 'gfmClose', 'sc-list', 'sc-edit', 'mBulk'].forEach((id) => {
    els[id] = { id, hidden: true, textContent: '', innerHTML: '', classList: cls(), focus() {}, hasAttribute: () => false, getAttribute: () => null };
  });
  if (opt.editing) els['sc-edit'].classList.add('on');
  const store = { family: FAMILY0(), rows: [ROW(opt.row)] };
  const ctx = {
    console: undefined, Date, Promise, setTimeout, JSON,
    GenoFamCalc: GFC, devGen: 0, calls, store,
    document: {
      getElementById: (id) => els[id] || null,
      addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
      contains: () => true, activeElement: null,
    },
    getDeviceRole: () => opt.device || 'office',
    mcHasLogin_: () => opt.login !== false,
    msAuthLoad_: () => Promise.resolve(),
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    navEnter() {}, navLeave() {},
    famCmp_: (v) => (Array.isArray(v) ? v : []).map((f) => [f.name || '', f.relation || '', f.phone || '', f.address || '', !!f.kp]),
    SUDialog: { confirm: (m) => { calls.push({ confirm: m }); return Promise.resolve(opt.answers ? opt.answers.shift() : true); } },
    apiGet: (p) => {
      calls.push({ get: JSON.parse(JSON.stringify(p)) });
      if (opt.get) return opt.get(p, ctx);
      return Promise.resolve({ section: { id: RID, name: '架空 甲', family: JSON.parse(JSON.stringify(store.family)) } });
    },
    apiPostRaw: (b) => {
      calls.push({ post: JSON.parse(JSON.stringify(b)) });
      if (opt.post) return opt.post(b, ctx);
      store.family = JSON.parse(JSON.stringify(b.changes[0].fields.family));
      if (opt.corruptAfterWrite) store.family[0].phone = '000-0000-0099';
      return Promise.resolve({ ok: true });
    },
    refreshRoster() { calls.push({ roster: 1 }); }, curResident: { id: RID }, openResident(id) { calls.push({ reopen: id }); },
  };
  ctx.window = ctx;
  ctx.SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: 'ok', role: opt.role || 'office' }),
    client: () => ({
      rpc: (name, args) => {
        calls.push({ rpc: name, args: JSON.parse(JSON.stringify(args)) });
        if (opt.rpc) { const r = opt.rpc(name, args, ctx); if (r) return r; }
        if (name === 'geno_fam_list') return Promise.resolve({ data: { ok: true, rows: store.rows }, error: null });
        if (name === 'geno_fam_done') { store.rows = []; return Promise.resolve({ data: { ok: true }, error: null }); }
        return Promise.resolve({ data: null, error: { code: 'PGRST202' } });
      },
    }),
  };
  vm.createContext(ctx);
  vm.runInContext(LAZY, ctx);
  vm.runInContext(SRC, ctx);
  const fire = (ev, target) => (handlers[ev] || []).forEach((fn) => fn(Object.assign({ target }, ev === 'keydown' ? { key: target.key } : {})));
  const btn = (attrs) => ({ closest: () => ({ id: attrs.id || '', hasAttribute: (a) => Object.prototype.hasOwnProperty.call(attrs, a), getAttribute: (a) => (a in attrs ? attrs[a] : null) }) });
  return {
    ctx, calls, els, store,
    click: (attrs) => fire('click', btn(attrs)),
    change: (t) => fire('change', Object.assign({ hasAttribute: (a) => a === 'data-gfm-i' && t.i != null, getAttribute: () => String(t.i) }, t)),
    input: (t) => fire('input', t),
    rpcs: (name) => calls.filter((c) => c.rpc === name),
    posts: () => calls.filter((c) => c.post),
  };
}
async function opened(opt) {
  const h = harness(opt);
  h.ctx.RmGenoFam.gate(); await tick();
  h.click({ id: 'gfmOpen' }); await tick();
  h.click({ 'data-gfm-pick': PID }); await tick();
  return h;
}

(async () => {
  group('A. 入口のボタン');
  {
    const h = harness(); h.ctx.RmGenoFam.gate(); await tick();
    const l = h.rpcs('geno_fam_list');
    t('事務所の端末・事務所のログイン: 反映待ちを全員分で聞く（p_resident は null）', l.length === 1 && l[0].args.p_resident === null, l);
    t('ボタンに「反映待ち 1」を出す', h.els.gfmOpen.hidden === false && /家族構成図からの直しの候補（反映待ち 1）/.test(h.els.gfmOpen.textContent), h.els.gfmOpen.textContent);
  }
  for (const c of [{ n: '現場の端末', o: { device: 'field' } }, { n: 'ログインしていない', o: { login: false } }, { n: '現場のアカウント', o: { role: 'field' } }]) {
    const h = harness(c.o); h.ctx.RmGenoFam.gate(); await tick();
    t(c.n + ': 共通 DB に聞かず、ボタンも出さない', h.rpcs('geno_fam_list').length === 0 && h.els.gfmOpen.hidden === true, h.calls);
  }
  {
    const h = harness({ rpc: (n) => (n === 'geno_fam_list' ? Promise.resolve({ data: { ok: true, rows: [] }, error: null }) : null) });
    h.ctx.RmGenoFam.gate(); await tick();
    t('反映待ちが無い時はボタンを出さない', h.els.gfmOpen.hidden === true);
  }
  {
    const h = harness(); h.ctx.RmGenoFam.gate(); h.ctx.devGen++; await tick();
    t('端末の用途が変わった後に届いた答えではボタンを出さない', h.els.gfmOpen.hidden === true);
  }

  group('B. 窓と1件を開く');
  {
    const h = harness({ row: { resident_name: '<img src=x onerror=alert(1)>' } });
    h.ctx.RmGenoFam.gate(); await tick();
    h.click({ id: 'gfmOpen' }); await tick();
    const body = h.els.gfmBody.innerHTML;
    t('一覧の氏名はエスケープして出す', body.indexOf('&lt;img src=x') >= 0 && body.indexOf('<img') < 0, body.slice(0, 300));
    t('一覧に人数（2人分）と開くボタン', /2人分/.test(body) && /data-gfm-pick="00000000-0000-4000-8000-000000000001"/.test(body));
    t('窓が開いた（入居者マスタの窓の印 on）', h.ctx.RmGenoFam.isOpen() === true);
  }
  {
    const h = await opened();
    const g = h.calls.filter((c) => c.get);
    t('開くと家族の欄（family）だけを番号で読む', g.length === 1 && g[0].get.action === 'getSection' && g[0].get.id === RID && g[0].get.section === 'family', g);
    const body = h.els.gfmBody.innerHTML;
    t('当てられる件（架空 丙）は✔・入居者マスタが先に直っている件（架空 丁）は✔を外して理由を出す',
      /data-gfm-i="0" checked/.test(body) && /data-gfm-i="1" disabled/.test(body) && /直せません：/.test(body), body.slice(0, 1200));
    t('直す前と後を並べる（連絡先・キーパーソン）', /000-0000-0002/.test(body) && /000-0000-0009/.test(body) && /キーパーソン|KP/.test(body), body.slice(0, 1200));
    t('開いただけでは書かない', h.posts().length === 0 && h.rpcs('geno_fam_done').length === 0);
  }

  group('C. 反映');
  {
    const h = await opened();
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    const seq = h.calls.map((c) => c.confirm ? 'confirm' : c.rpc ? c.rpc + (c.args.p_resident ? '(' + c.args.p_resident + ')' : '') : c.get ? 'get' : c.post ? 'post' : c.roster ? 'roster' : c.reopen ? 'reopen' : '?');
    const iC = seq.indexOf('confirm'), iF = seq.indexOf('geno_fam_list(' + RID + ')'), iP = seq.indexOf('post'), iD = seq.indexOf('geno_fam_done');
    t('確かめ → 候補の読み直し → 家族の欄の読み直し → 書く → 読み直し → 反映の印 の順', iC >= 0 && iC < iF && iF < iP && iP < iD && seq.slice(iF, iD).filter((x) => x === 'get').length === 2, seq);
    const post = h.posts()[0] && h.posts()[0].post;
    const fam = post && post.changes[0].fields.family;
    t('savePartial の family だけを、この方の番号で書く', post && post.action === 'savePartial' && post.changes.length === 1 && post.changes[0].id === RID && Object.keys(post.changes[0].fields).join() === 'family', post);
    t('✔の件だけ当たる（架空 丙→架空 丙改・連絡先・キーパーソン）・住所はそのまま', fam && fam[1].name === '架空 丙改' && fam[1].phone === '000-0000-0009' && fam[1].kp === true && fam[1].address === '見本の住所2', fam && fam[1]);
    t('当てない行（架空 乙の緊急連絡・架空 丁の続柄）はそのまま', fam && fam[0].emergency === '1' && fam[0].kp === true && fam[2].relation === '次男', fam);
    const d = h.rpcs('geno_fam_done')[0];
    t('反映の印: applied・当てた件数 1・見比べた版 2・外した件は添え書きに残す', d && d.args.p_id === PID && d.args.p_state === 'applied' && d.args.p_count === 1 && d.args.p_rev === 2 && /^2件のうち 1件を反映。架空 丁：入居者マスタの方が先に直っています$/.test(d.args.p_note), d);   // ✔が初めから外れた件は本当の理由（2回目の反証レビュー指摘4）
    t('名簿を取り直し、開いている方なら開き直す', h.calls.some((c) => c.roster) && h.calls.some((c) => c.reopen === RID));
    t('終わりの文に直した件数（✔を外した件は数えない）', /架空 甲 様の家族の欄を 1件直しました/.test(h.els.gfmBody.innerHTML) && !/直さなかった件/.test(h.els.gfmBody.innerHTML), h.els.gfmBody.innerHTML.slice(0, 400));
  }
  {
    const h = await opened({ answers: [false] });
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('確かめで「いいえ」なら何も書かない', h.calls.some((c) => c.confirm) && h.posts().length === 0 && h.rpcs('geno_fam_done').length === 0);
  }
  {
    const h = await opened({ editing: true });
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('編集画面を開いている間は確かめも書き込みもせず断る', !h.calls.some((c) => c.confirm) && h.posts().length === 0 && /編集画面・一括編集を閉じて/.test(h.els.gfmBody.innerHTML));
  }
  {
    const h = await opened();
    h.store.rows = [ROW({ rev: 3 })];   // 開いている間に家族構成図から送り直された
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('送り直された候補は書かない（版が違う）', h.posts().length === 0 && h.rpcs('geno_fam_done').length === 0 && /送り直されました/.test(h.els.gfmBody.innerHTML), h.els.gfmBody.innerHTML.slice(0, 400));
  }
  {
    const h = await opened();
    h.store.rows = [ROW({ state: 'skipped' })];
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('ほかの方が先に見送った候補は書かない', h.posts().length === 0 && /先に見送り/.test(h.els.gfmBody.innerHTML));
  }
  {
    const h = await opened();
    h.store.family[1].phone = '000-0000-0007';   // 開いた後に入居者マスタで直った
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('読み直した家族の欄が直す前と違えば書かない', h.posts().length === 0 && /当てられる件がありません/.test(h.els.gfmBody.innerHTML), h.els.gfmBody.innerHTML.slice(0, 400));
  }
  {
    const h = await opened();
    /* 前に書けて反映の印だけ残せなかった場面: 家族の欄はもう直した後の値 */
    Object.assign(h.store.family[1], { name: '架空 丙改', phone: '000-0000-0009', kp: true });
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    const d = h.rpcs('geno_fam_done')[0];
    t('もう直した後の値なら家族の欄は書かず、反映の印（applied）だけ残す', h.posts().length === 0 && d && d.args.p_state === 'applied' && d.args.p_count === 1
      && /反映の印だけ残しました/.test(h.els.gfmBody.innerHTML), { d, body: h.els.gfmBody.innerHTML.slice(0, 400) });
    const post0 = h.calls.filter((c) => c.post);
    t('印だけの時も、外した件は添え書きに残す', d && /^2件のうち 1件を反映。/.test(d.args.p_note), d && d.args.p_note);
  }
  {
    const h = await opened();
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    const post = h.posts()[0] && h.posts()[0].post;
    t('書く時に氏名を添える（開いてから別の方に変わっていたらサーバーが中止する）', post && post.changes[0].name === '架空 甲', post && post.changes[0]);
  }
  {
    const h = await opened({ corruptAfterWrite: true });
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('書いた後の読み直しが違う時は反映の印を残さない（反映待ちのまま）', h.posts().length === 1 && h.rpcs('geno_fam_done').length === 0 && /読み直すと、家族の欄が直した内容と違います/.test(h.els.gfmBody.innerHTML));
  }
  {
    const h = await opened({ post: () => Promise.resolve({ ok: false, error: 'x' }) });
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('書けなかった時は反映の印を残さない', h.rpcs('geno_fam_done').length === 0 && /家族の欄を書けませんでした/.test(h.els.gfmBody.innerHTML));
  }
  {
    const h = await opened();
    h.change({ i: 0, checked: false }); await tick();
    h.click({ 'data-gfm': 'apply' }); await tick(30);
    t('✔を全部外した時は書かない', !h.calls.some((c) => c.confirm) && h.posts().length === 0 && /反映する方に✔/.test(h.els.gfmBody.innerHTML));
  }

  group('D. 見送り');
  {
    const h = await opened();
    h.click({ 'data-gfm': 'skip' }); await tick();
    t('理由が無ければ送らない', h.rpcs('geno_fam_done').length === 0 && /見送る理由を選んで/.test(h.els.gfmBody.innerHTML));
    h.change({ id: 'gfmWhy', value: '家族構成図の書き間違い' });
    h.input({ id: 'gfmWhyMore', value: '見本の補足' });
    h.click({ 'data-gfm': 'skip' }); await tick(20);
    const d = h.rpcs('geno_fam_done')[0];
    t('理由と補足を skipped で残す（版つき）・家族の欄は書かない', d && d.args.p_state === 'skipped' && d.args.p_note === '家族構成図の書き間違い・見本の補足' && d.args.p_count === null && d.args.p_rev === 2 && h.posts().length === 0, d);
    t('見送りの後の文', /見送りを残しました/.test(h.els.gfmBody.innerHTML));
  }

  group('E. 端末の用途が変わった');
  {
    const h = harness({ get: (p, ctx) => { ctx.devGen++; return Promise.resolve({ section: { id: RID, name: '架空 甲', family: FAMILY0() } }); } });
    h.ctx.RmGenoFam.gate(); await tick();
    h.click({ id: 'gfmOpen' }); await tick();
    h.click({ 'data-gfm-pick': PID }); await tick();
    const b = h.els.gfmBody.innerHTML;
    t('読んでいる間に用途が変わった答え（家族の欄）は当てない（読み込み中のまま・反映は押せない）', /家族の欄を読んでいます/.test(b) && /data-gfm="apply" disabled/.test(b) && !/直せません：/.test(b), b.slice(0, 600));
    h.ctx.RmGenoFam.purge();
    t('purge で窓を閉じて中身を消す', h.ctx.RmGenoFam.isOpen() === false && h.els.gfmBody.innerHTML === '' && h.els.gfmOpen.hidden === true);
  }

  say('\n入居者マスタの家族構成図からの直しの候補: ' + pass + ' 件合格 / ' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})();
