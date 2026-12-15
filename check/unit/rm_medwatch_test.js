/* 入居者マスタの薬の見守り（rm-medwatch.js・2026-12-15 本人指示）の試験
   実行: node check/unit/rm_medwatch_test.js
   守ること: 事務所の端末で事務所・管理者としてログインしている時だけ、一覧を読んだ後に見る点を付け、「👀 薬の見守り（気になる n）」を出す。
     窓は確定した日の新しい順・変わった行はエスケープして出す・［確かめた］は can_decide の人だけ・申し送りの候補と［写す］は全員。
     保存・反映の後の見る点付けは保存の口の答えを見るだけ（本文・答えを変えない）。現場の端末・口が無い時は出さない。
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
const tick = (n) => new Promise((r) => { let i = n || 10; const go = () => (--i <= 0 ? r() : setImmediate(go)); setImmediate(go); });

const row = (id, o) => Object.assign({ id, rid: 'K' + id, name: '見本 甲', room: '101', active: true, on: '2026-12-13',
  changes: { add: ['ゾルピデム錠5mg 1錠 寝る前'], del: [], chg: [] }, kinds: ['add'], points: ['ふらつき', '眠気', '転倒'], version: null,
  d3: null, d3At: null, d3Ack: null, d7: null, d7At: null, d7Ack: null }, o || {});

function harness(o) {
  o = o || {};
  const calls = [], timers = [], clicks = [];
  const cls = () => { const s = new Set(); return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }; };
  const els = {
    mwOpen: { id: 'mwOpen', hidden: true, textContent: '' },
    mMedWatch: { id: 'mMedWatch', classList: cls(), contains: () => true },
    mMedWatchH: { focus() {} },
    mwBody: { innerHTML: '' }
  };
  let list = o.list || { ok: true, ver: 1, today: '2026-12-15', rows: [row(1, { d3: 'concern' }), row(2, { on: '2026-11-01', name: '試験 乙', d7: 'concern', d7Ack: '2026-11-09T00:00:00Z' })], can_decide: !!o.can };
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date, isFinite,
    setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout() {},
    document: { getElementById: (id) => els[id] || null, addEventListener: (k, f) => { if (k === 'click') clicks.push(f); }, activeElement: null, contains: () => true },
    navigator: {},
    getDeviceRole: () => o.role || 'office', devGen: 0,
    mcHasLogin_: () => o.login !== false,
    msAuthLoad_: () => Promise.resolve(),
    navEnter: () => calls.push({ nav: 'enter' }), navLeave() {}, toast: (m) => calls.push({ toast: m }),
    apiPost: (body) => { calls.push({ post: body.action }); return o.postFail ? Promise.reject(new Error('x')) : Promise.resolve({ ok: true }); },
    apiPostRaw: (body) => { calls.push({ raw: body.action, op: body.op }); return Promise.resolve(o.rawAns ? o.rawAns(body) : { ok: true }); }
  };
  ctx.window = ctx;
  ctx.SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: 'ok', role: o.acct || 'office' }),
    client: () => ({ rpc: (n, a) => {
      calls.push({ rpc: n, args: a });
      if (o.none) return Promise.resolve({ error: { code: 'PGRST202' } });
      if (n === 'med_watch_list') return o.listErr && o.listErr() ? Promise.resolve({ error: { message: 'Failed to fetch' } }) : Promise.resolve({ data: list });
      if (n === 'med_watch_classify' && o.classifyHang) return new Promise(() => {});
      if (n === 'med_watch_ack') return Promise.resolve({ data: o.ack || { ok: true, written: true } });
      return Promise.resolve({ data: { ok: true, written: true } });
    } })
  };
  vm.createContext(ctx);
  vm.runInContext(read('med-watch-table.js'), ctx);
  vm.runInContext(read('med-watch-calc.js'), ctx);
  vm.runInContext(read('su-medwatch-sweep.js'), ctx);
  vm.runInContext(read('rm-medwatch.js'), ctx);
  const click = (target) => {
    const tg = Object.assign({ id: '', attrs: {} }, target);
    tg.hasAttribute = (k) => k in tg.attrs; tg.getAttribute = (k) => (k in tg.attrs ? tg.attrs[k] : null); tg.closest = () => tg;
    clicks.forEach((f) => f({ target: tg }));
  };
  return { ctx, calls, els, timers, click, setList: (l) => { list = l; }, rpcs: () => calls.filter((c) => c.rpc) };
}

(async () => {
  say('■ ボタンと見る点を付ける');
  {
    const h = harness();
    h.ctx.RmMedWatch.gate(); await tick();
    const cl = h.rpcs().filter((c) => c.rpc === 'med_watch_classify');
    t('事務所としてログイン: 一覧を1回読み、見る点が要る行だけ付ける（確定した日が今日−9日より前の行は付けない）', h.rpcs().filter((c) => c.rpc === 'med_watch_list').length === 1 && h.rpcs()[0].args.p_days === 21 && cl.length === 1 && cl[0].args.p_id === 1 && cl[0].args.p_changes, cl);
    t('ボタン「👀 薬の見守り（気になる n）」（確かめた「気になる」は数えない）', h.els.mwOpen.hidden === false && h.els.mwOpen.textContent === '👀 薬の見守り（気になる 1）', h.els.mwOpen);
  }
  for (const [name, o] of [['現場の端末', { role: 'field' }], ['ログインしていない', { login: false }], ['現場のアカウント', { acct: 'field' }]]) {
    const h = harness(o);
    h.ctx.RmMedWatch.gate(); await tick();
    t(name + 'では読まない・出さない', h.els.mwOpen.hidden === true && h.rpcs().filter((c) => c.rpc === 'med_watch_list').length === 0);
  }
  {
    const h = harness({ none: true });
    h.ctx.RmMedWatch.gate(); await tick();
    t('口が無い（0222 の前）時はボタンを出さない', h.els.mwOpen.hidden === true);
  }
  {
    const h = harness({ list: { ok: true, ver: 1, today: '2026-12-15', rows: [], can_decide: true } });
    h.ctx.RmMedWatch.gate(); await tick();
    t('行が無い時はボタンを出さない', h.els.mwOpen.hidden === true);
  }
  {
    const h = harness({ classifyHang: true });
    h.ctx.RmMedWatch.gate(); await tick();
    t('★ボタンは一覧を読めた時点ですぐ出す（見る点付けの終わりを待たない）', h.els.mwOpen.hidden === false && h.els.mwOpen.textContent === '👀 薬の見守り（気になる 1）' &&
      h.rpcs().filter((c) => c.rpc === 'med_watch_classify').length === 1);
  }
  {
    let fail = false;
    const h = harness({ listErr: () => fail });
    h.ctx.RmMedWatch.gate(); await tick();
    const t0 = h.els.mwOpen.textContent;
    fail = true;
    h.ctx.RmMedWatch.gate(); await tick();
    t('★頭で隠さない・一覧を読めなかった時は前のボタンのまま', t0 === '👀 薬の見守り（気になる 1）' && h.els.mwOpen.hidden === false && h.els.mwOpen.textContent === t0 &&
      h.rpcs().filter((c) => c.rpc === 'med_watch_list').length === 2);
  }
  {
    const h = harness();
    h.ctx.RmMedWatch.gate(); await tick();
    h.ctx.getDeviceRole = () => 'field';
    h.ctx.RmMedWatch.gate(); await tick();
    t('現場の端末に変わったら隠す', h.els.mwOpen.hidden === true);
  }

  say('■ 窓');
  {
    const bad = row(3, { on: '2026-12-14', name: '<img src=x onerror=1>', room: '"><b>', changes: { add: ['<script>x</script>'], del: [], chg: [{ from: 'A<i>', to: 'B&' }] }, points: null, d7: 'concern' });
    const h = harness({ can: false, list: { ok: true, ver: 1, today: '2026-12-15', rows: [row(1, { d3: 'concern' }), row(2, { on: '2026-11-01', name: '試験 乙', d3: 'ok', d7: 'concern', d7Ack: '2026-11-09T00:00:00Z' }), bad], can_decide: false } });
    h.click({ id: 'mwOpen' }); await tick();
    const H = h.els.mwBody.innerHTML;
    t('★氏名・変わった行はエスケープして出す', !/<img|<script>|<b>|<i>/.test(H) && /&lt;img src=x onerror=1&gt;/.test(H) && /&lt;script&gt;/.test(H) && /A&lt;i&gt; → B&amp;/.test(H), H.slice(0, 300));
    t('確定した日の新しい順（21日より古い確かめていない行が混ざっても）', H.indexOf('&lt;img') < H.indexOf('見本 甲') && H.indexOf('見本 甲') < H.indexOf('試験 乙'));
    t('印: まだ・変わりなし・気になる（確かめていない）・気になる（確かめた）', /3日目<\/span> まだ/.test(H) && /3日目<\/span> 変わりなし/.test(H) && /⚠ 気になる（確かめていない）/.test(H) && /気になる（確かめた）/.test(H));
    t('★［確かめた］は can_decide の人だけ（押せない方には出さず、押せる人を書く）', !/data-mwk-ack/.test(H) && /薬の見直し/.test(H));
    t('申し送りの候補の文と［写す］は全員に出す（確かめていない「気になる」だけ）', (H.match(/data-mwk-copy/g) || []).length === 2 && /見本 甲さん：薬の追加（12\/13）から3日目の見守りで、気になることがありました/.test(H));
    t('見る点（付いていない行は6つ全部を見ると書く）', /見る点：ふらつき・眠気・転倒/.test(H));
    t('★種類と見る点の語は帯・申し送りの候補と同じ（MedWatch.kindText・pointsText）', /確定した日 12\/14・追加/.test(H) && /<span class="mwk-k">量・飲み方の変更<\/span>/.test(H) &&
      /見る点：ふらつき・眠気・食欲・便通・血圧・転倒（6つ全部）/.test(H) && !/まだ付いていません/.test(H));
    t('★申し送りの候補に居室を入れ、欄は5行', /101 見本 甲さん：薬の追加/.test(H) && /readonly rows="5"/.test(H) && !/rows="3"/.test(H));
    t('戻るの段を積む（navEnter）', h.calls.some((c) => c.nav === 'enter'));
  }
  {
    const h = harness({ can: true });
    h.click({ id: 'mwOpen' }); await tick();
    t('★can_decide の人には［確かめた］', /data-mwk-ack="1\|3"/.test(h.els.mwBody.innerHTML));
    const n0 = h.rpcs().filter((c) => c.rpc === 'med_watch_list').length;
    h.click({ attrs: { 'data-mwk-ack': '1|3' } }); await tick();
    const a = h.rpcs().find((c) => c.rpc === 'med_watch_ack');
    t('［確かめた］で med_watch_ack(id, day) を送り、一覧を読み直す', a && a.args.p_id === 1 && a.args.p_day === 3 && h.rpcs().filter((c) => c.rpc === 'med_watch_list').length === n0 + 1);
  }
  {
    const h = harness({ can: true, ack: { ok: false, error: 'denied' } });
    h.click({ id: 'mwOpen' }); await tick();
    h.click({ attrs: { 'data-mwk-ack': '1|3' } }); await tick();
    t('denied の時は押せる人を書く', /薬の見直し」を許された方だけです/.test(h.els.mwBody.innerHTML));
    h.ctx.RmMedWatch.purge();
    t('捨てる（purge）と窓の中身も消える', h.els.mwBody.innerHTML === '' && h.els.mwOpen.hidden === true);
  }
  {
    const h = harness();
    h.click({ id: 'mwOpen' }); await tick();
    const n0 = h.rpcs().length;
    h.click({ id: 'mwClose' }); await tick();
    t('閉じただけでは一覧を読み直さない（一覧は開いた記録を残すため）', h.rpcs().length === n0 && h.els.mwOpen.hidden === false);
  }

  say('■ 保存・反映の後');
  {
    const h = harness();
    const before = h.timers.length;
    const p = h.ctx.apiPost({ action: 'saveResident' });
    t('保存の口は同じ答えを返す（本文・答えを変えない）', p && typeof p.then === 'function');
    const r = await p;
    await tick();
    t('保存の後に見る点付けを1回予約する', r && r.ok === true && h.timers.length === before + 1 && h.calls.some((c) => c.post === 'saveResident'));
    h.ctx.apiPostRaw({ action: 'medCand', op: 'ping' }); await tick();
    t('問い合わせ（ping）では予約しない', h.timers.length === before + 1);
    h.ctx.apiPostRaw({ action: 'medCand', op: 'apply' }); await tick();
    t('反映（medCand apply）の後も予約する', h.timers.length === before + 2);
    t('書く種類の見分け', h.ctx.RmMedWatch.medWrite({ action: 'savePartial' }) && !h.ctx.RmMedWatch.medWrite({ action: 'getRoster' }));
    for (const b of [{ action: 'medCand', op: 'yjLog', id: 'K1' }, { action: 'medCand', op: 'yjAudit' }, { action: 'medCand', op: 'yjAudit', countOnly: true },
      { action: 'medCand', op: 'yjReview', id: 'K1' }, { action: 'medCand', op: 'decide' }, { action: 'medCand' }, { action: 'setState' }]) {
      const n0 = h.timers.length;
      await h.ctx.apiPostRaw(b); await tick();
      t('★読み取り・定期薬を書かない送りでは走らせない: ' + (b.op || b.action) + (b.countOnly ? '（countOnly）' : ''), h.timers.length === n0 && !h.ctx.RmMedWatch.medWrite(b));
    }
  }
  {
    const h = harness({ rawAns: (b) => (b.op === 'apply' ? { ok: false, error: 'conflict' } : { ok: true }) });
    const before = h.timers.length;
    const r = await h.ctx.apiPostRaw({ action: 'medCand', op: 'apply' }); await tick();
    t('★答えが ok:false の反映では走らせない（答えはそのまま返す）', r.ok === false && r.error === 'conflict' && h.timers.length === before);
    const r2 = await h.ctx.apiPostRaw({ action: 'savePartial' }); await tick();
    t('ok:true の一括編集の保存では走らせる', r2.ok === true && h.timers.length === before + 1);
  }
  {
    const h = harness({ rawAns: () => ({ unverified: true }) });
    const before = h.timers.length;
    await h.ctx.apiPostRaw({ action: 'medCand', op: 'apply' }); await tick();
    t('ok の無い答え（ログインを確かめられない等）では走らせない', h.timers.length === before);
  }
  {
    const h = harness({ postFail: true });
    const before = h.timers.length;
    let err = null; await h.ctx.apiPost({ action: 'saveResident' }).catch((e) => { err = e; }); await tick();
    t('失敗した保存の答え（例外）はそのまま返し、予約しない', err && err.message === 'x' && h.timers.length === before);
  }

  say('■ 置き方');
  const SRC = read('rm-medwatch.js');
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
  t('端末に保存しない・console を使わない', !/localStorage|sessionStorage|indexedDB|console\./.test(code));
  const HTML = read('resident-master.html');
  const srcs = [...HTML.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]);
  t('rm-lazy.js の後に 計算 → 見る点付け → 窓 の順で読む', srcs.indexOf('rm-lazy.js') < srcs.indexOf('med-watch-calc.js') && srcs.indexOf('med-watch-calc.js') < srcs.indexOf('su-medwatch-sweep.js') && srcs.indexOf('su-medwatch-sweep.js') < srcs.indexOf('rm-medwatch.js'));
  t('ボタンは受診の結果の薬・家族構成図の直しの候補の隣・初めは隠す', /id="gfmOpen"[^\n]*\n[^\n]*\n\s*<button class="bulk-open" id="mwOpen" type="button" hidden>👀 薬の見守り<\/button>/.test(HTML));
  t('窓（mMedWatch）がある', /<div class="modal" id="mMedWatch" role="dialog" aria-modal="true" aria-labelledby="mMedWatchH">/.test(HTML) && /id="mwBody"/.test(HTML));
  const BOOT = read('resident-master-boot.js'), EDIT = read('resident-master-edit.js');
  t('一覧を読んだ後に gate・用途が変わったら purge・戻るで閉じる', /RmMedWatch\.gate\(\)/.test(BOOT) && /RmMedWatch\.purge\(\)/.test(BOOT) && /RmMedWatch\.isOpen\(\)\)return function\(\)\{return RmMedWatch\.close\(true\)\}/.test(EDIT));
  t('窓とボタンは印刷しない', /@media print\{#mMedWatch,#mwOpen\{display:none !important\}\}/.test(read('resident-master.css')));
  t('公開するファイルに入っている（.gitignore）', /^!\/rm-medwatch\.js$/m.test(read('.gitignore')));

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
