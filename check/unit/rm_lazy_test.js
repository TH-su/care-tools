/* 入居者マスタ：開いた直後の一覧と詳細に要らない窓の部品を、その窓を開いた時だけ読む（rm-lazy.js・2026-12-13 本人指示）の試験
 *
 *   node check/unit/rm_lazy_test.js
 *
 * A. 画面の札: 窓の部品（hv-med-calc.js・hv-med-alert.js・rm-hvmed.js・geno-fam-calc.js・rm-genofam.js）は画面の札にも先読みの指示にも無く、
 *    rm-lazy.js を画面の部品（resident-master-boot.js）の後に読む。ログインの部品（supabase-js・su-auth.js）は su-devcfg.js の前で、
 *    役割の確かめ（su-app-gate.js）が差し込む物と同じ版。頭の CSS は resident-master.css の1本で、画面に <style> は残っていない
 * B. 見張り: 最初から読む部品（画面の札の全部と画面の中のスクリプト）は、窓の部品の中の名前（HvMedCalc・HvMedAlert・GenoFamCalc と、
 *    窓の部品の関数）を直接使わない。window.RmHvMed・window.RmGenoFam は入口が持つ gate・purge・isOpen・close だけを使う
 * C. 版: 読む表（FILES）の版は、同じ部品を読むほかの画面（受診連絡）と同じ。部品は公開の許可（.gitignore）にある
 * D. 読み込み（偽物の document で動かす）: 同じ部品を2回読まない・先に読む部品を読み終えてから窓の部品・読めなかった部品はタグを外して
 *    次に押した時に読み直す（読めた部品は読み直さない）・読んでいる間に端末の用途が変わったら窓を開かない・現場の端末では何も読まない
 * ★架空データだけ。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 400))); }
}
const group = (s) => console.log('\n' + s);

const HTML = rd('resident-master.html');
const LZ = rd('rm-lazy.js');
const LAZY = ['hv-med-calc.js', 'hv-med-alert.js', 'rm-hvmed.js', 'geno-fam-calc.js', 'rm-genofam.js', 'res-ins-calc.js', 'rm-ins.js', 'res-event-calc.js', 'su-res-event.js', 'rm-event.js', 'res-svc-calc.js', 'rm-svc.js', 'res-paper-calc.js', 'rm-paper.js', 'res-cert-calc.js', 'rm-cert.js'];   // 証の期限（2026-12-20）の2本・出来事を入れる（2026-12-23）の3本・自費サービス（2026-12-26）の2本を足した
const noComments = (h) => h.replace(/<!--[\s\S]*?-->/g, '');
const srcs = [...noComments(HTML).matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
const pre = [...HTML.matchAll(/<link rel="preload" as="script" href="([^"]+)"/g)].map((m) => m[1]);
const base = (s) => s.split('?')[0];

group('A. 画面の札');
t('窓の部品は画面の札にも先読みの指示にも無い', LAZY.every((f) => !srcs.some((s) => base(s) === f) && !pre.some((s) => base(s) === f)), srcs.filter((s) => LAZY.includes(base(s))));
const iBoot = srcs.findIndex((s) => base(s) === 'resident-master-boot.js'), iLazy = srcs.findIndex((s) => base(s) === 'rm-lazy.js');
t('rm-lazy.js は画面の部品（resident-master-boot.js）の後に読む', iBoot >= 0 && iLazy > iBoot, { iBoot, iLazy });
const iSb = srcs.indexOf('supabase-js-2.112.4.js'), iAuth = srcs.findIndex((s) => base(s) === 'su-auth.js'), iCfg = srcs.findIndex((s) => base(s) === 'su-devcfg.js'), iErr = srcs.findIndex((s) => base(s) === 'su-errors.js');
t('ログインの部品は su-errors.js の後・su-devcfg.js の前（supabase-js → su-auth.js の順）', iErr === 0 && iSb === 1 && iAuth === 2 && iCfg === 3, srcs.slice(0, 4));
const vAuthGate = (/var V_AUTH = '([^']+)'/.exec(rd('su-app-gate.js')) || [])[1], vSbGate = (/var V_SB = '([^']+)'/.exec(rd('su-app-gate.js')) || [])[1];
t('ログインの部品の版は役割の確かめ（su-app-gate.js）が差し込む物と同じ（二重に読まない）', srcs[iAuth] === vAuthGate && srcs[iSb] === vSbGate, [srcs[iAuth], vAuthGate, srcs[iSb], vSbGate]);
t('頭の CSS は resident-master.css の1本で、画面に <style> は残っていない', (HTML.match(/<link rel="stylesheet" href="resident-master\.css\?v=[^"]+">/g) || []).length === 1 && !/<style[\s>]/i.test(noComments(HTML)));
t('resident-master.css は空でなく、公開の許可にある', rd('resident-master.css').length > 100000 && /^!\/resident-master\.css$/m.test(rd('.gitignore')));

group('B. 見張り（最初から読む部品は窓の部品の中の名前を使わない）');
{
  const eager = srcs.filter((s) => !/^supabase-js-/.test(s) && base(s) !== 'rm-lazy.js').map(base).filter((f) => fs.existsSync(path.join(ROOT, f)));
  const inline = [...noComments(HTML).matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
  const texts = eager.map((f) => [f, strip(rd(f))]).concat([['（画面の中）', strip(inline)]]);
  /* 窓の部品が大域に出す名前は計算の部品の窓口だけ（rm-hvmed.js・rm-genofam.js は包みの中に閉じ、RmLazy.mount で渡すだけ） */
  const inner = new Set(['HvMedCalc', 'HvMedAlert', 'GenoFamCalc']);
  const COMMON = new Set();
  const hits = [];
  for (const [f, s] of texts) for (const n of inner) if (!COMMON.has(n) && new RegExp('(?<![\\w$.])' + n.replace(/\$/g, '\\$') + '(?![\\w$])').test(s)) hits.push(f + ':' + n);
  t('最初から読む部品・画面の中のスクリプトは、窓の部品の計算の窓口（HvMedCalc・HvMedAlert・GenoFamCalc）を直接使わない', hits.length === 0, hits);
  const leak = ['rm-hvmed.js', 'rm-genofam.js'].filter((f) => /window\.[A-Za-z_$][\w$]*\s*=(?!=)/.test(strip(rd(f))));
  t('窓の部品は大域の名前を足さない（入口は rm-lazy.js が持つ・中身は RmLazy.mount で渡す）', leak.length === 0 && ['rm-hvmed.js', 'rm-genofam.js'].every((f) => /RmLazy\.mount\('(hvmed|genofam)'/.test(rd(f))), leak);
  const uses = [];
  for (const [f, s] of texts) for (const m of s.matchAll(/\b(RmHvMed|RmGenoFam)\.([A-Za-z_$][\w$]*)/g)) uses.push(f + ':' + m[1] + '.' + m[2]);
  t('window.RmHvMed・window.RmGenoFam は入口が持つ gate・purge・isOpen・close だけを使う', uses.length > 0 && uses.every((u) => /\.(gate|purge|isOpen|close)$/.test(u)), uses);
}

group('C. 版と公開の許可');
const FILES = (() => { const ctx = { window: {}, document: { addEventListener() {}, getElementById() { return null; } } }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(LZ, ctx); return ctx.RmLazy.FILES; })();
const all = [].concat(...Object.values(FILES).map((f) => f.deps.concat([f.main])));
/* 2026-12-20: 証の期限の窓（ins・計算の部品・添付の部品・窓の部品の3本）を足したので、表の数を 5本から 8本へ直した（前の2つの窓の5本は下の C の行で今までどおり確かめる） */
/* 2026-12-23: 出来事を入れる窓（event・計算・帯と行の部品・連絡の順番の箱・窓の部品の4本）を足したので 8本から 12本へ直した */
/* 2026-12-26: 自費サービスの窓（svc・計算・窓の部品の2本）を足したので 12本から 14本へ直した */
/* 2026-12-26: 書類の台帳の窓（paper・証の期限と同じ計算の部品・計算・窓の部品の3本）を足したので 14本から 17本へ直した */
t('読む表に20本（受診の結果の薬3本・家族構成図の直しの候補2本・証の期限3本・出来事4本・自費サービス2本・書類の台帳3本・認定の申請3本）', JSON.stringify(Object.keys(FILES)) === '["hvmed","genofam","ins","event","svc","paper","cert"]' && LAZY.every((f) => all.some((s) => base(s) === f)) && all.length === 20, all);
const HV = rd('hospital-visit.html');
for (const f of ['hv-med-calc.js', 'hv-med-alert.js']) {
  const v1 = all.find((s) => base(s) === f), v2 = (new RegExp('<script src="(' + f.replace('.', '\\.') + '\\?v=[^"]+)"').exec(HV) || [])[1];
  t(f + ' の版は受診連絡の画面と同じ', v1 && v1 === v2, [v1, v2]);
}
t('窓の部品は先に読む部品の後（受診の結果の薬: 計算の2本 → rm-hvmed.js・家族構成図: 計算 → rm-genofam.js）', base(FILES.hvmed.main) === 'rm-hvmed.js' && base(FILES.genofam.main) === 'rm-genofam.js'
  && FILES.hvmed.deps.map(base).join() === 'hv-med-calc.js,hv-med-alert.js' && FILES.genofam.deps.map(base).join() === 'geno-fam-calc.js');
const GI = rd('.gitignore');
t('部品は全部公開の許可にある（rm-lazy.js を含む）', LAZY.concat(['rm-lazy.js']).every((f) => new RegExp('^!/' + f.replace('.', '\\.') + '$', 'm').test(GI)));
t('rm-lazy.js は端末に保存しない・console を使わない', !/localStorage|sessionStorage|indexedDB|console\./.test(LZ.replace(/\/\*[\s\S]*?\*\//g, '')));

group('D. 読み込み（偽物の document で動かす）');
function harness(opt) {
  opt = opt || {};
  const els = {}, handlers = {}, appended = [], toasts = [], rpcs = [];
  ['hvmOpen', 'mHvMed', 'hvmBody', 'gfmOpen', 'mGenoFam', 'gfmBody'].forEach((id) => {
    const s = new Set();
    els[id] = { id, hidden: true, textContent: '', innerHTML: '', attrs: {}, classList: { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) },
      setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, closest(sel) { return sel === '#' + id ? this : null; } };
  });
  const timers = [];
  const ctx = {
    Promise, devGen: 0,
    setTimeout: (fn, ms) => { if (ms < 20000) return setTimeout(fn, ms); const o = { fn, dead: false, fake: true }; timers.push(o); return o; },
    clearTimeout: (t) => { if (t && t.fake) t.dead = true; else clearTimeout(t); },
    getDeviceRole: () => ctx.role, role: opt.role || 'office',
    mcHasLogin_: () => true, msAuthLoad_: () => Promise.resolve(),
    toast: (m) => toasts.push(m),
    SUAuth: { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: 'office', email: 'clerk@example.test' }),
      client: () => ({ rpc: (n) => { rpcs.push(n); return Promise.resolve({ data: { ok: true, rows: [{}, {}] } }); } }) },
    document: {
      getElementById: (id) => els[id] || null,
      querySelector: (sel) => (sel === '.modal.on' ? (['mHvMed', 'mGenoFam'].map((k) => els[k]).find((e) => e.classList.contains('on')) || null) : null),
      addEventListener: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); },
      createElement: () => ({ set src(v) { this._src = v; }, get src() { return this._src; }, parentNode: null }),
      head: { appendChild(s) { s.parentNode = this; appended.push(s); }, removeChild(s) { s.parentNode = null; s.removed = true; } },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(LZ, ctx);
  /* 窓の部品が読めた時に動く中身（mount を呼ぶ）。開いた回数を数える */
  const opened = { hvmed: 0, genofam: 0 };
  ctx.finish = (i, ok) => { const s = appended[i]; if (ok && /rm-hvmed\.js/.test(s._src)) ctx.RmLazy.mount('hvmed', { open: () => opened.hvmed++, close: () => true, purge() {} });
    if (ok && /rm-genofam\.js/.test(s._src)) ctx.RmLazy.mount('genofam', { open: () => opened.genofam++, close: () => true, purge() {} });
    ok ? s.onload() : s.onerror(); };
  ctx.click = (id) => handlers.click.forEach((fn) => fn({ target: els[id] }));
  ctx.fire = () => { timers.splice(0).forEach((o) => { if (!o.dead) o.fn(); }); };
  return { ctx, els, appended, toasts, rpcs, opened };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const names = (a) => a.map((s) => base(s._src));
(async () => {
  {
    const h = harness();
    h.ctx.click('hvmOpen'); h.ctx.click('hvmOpen'); await tick();
    t('押すと先に読む部品だけを差し込む（2回押しても1回だけ）', names(h.appended).join() === 'hv-med-calc.js,hv-med-alert.js', names(h.appended));
    t('差し込んだ部品は並べた順に動く（async=false）', h.appended.every((s) => s.async === false));
    h.ctx.finish(0, true); await tick();
    t('先に読む部品を全部読み終えるまで窓の部品は読まない', names(h.appended).length === 2);
    h.ctx.finish(1, true); await tick(); await tick();
    t('先に読む部品を読み終えたら窓の部品を読む', names(h.appended).join() === 'hv-med-calc.js,hv-med-alert.js,rm-hvmed.js', names(h.appended));
    h.ctx.finish(2, true); await tick(); await tick(); await tick();
    t('窓の部品を読み終えたら窓を1回開く', h.opened.hvmed === 1, h.opened);
    h.ctx.click('hvmOpen'); await tick();
    t('2回目に押した時は読み直さずに開く', h.appended.length === 3 && h.opened.hvmed === 2, { n: h.appended.length, o: h.opened });
  }
  {
    const h = harness();
    h.ctx.click('gfmOpen'); await tick();
    h.ctx.finish(0, true); await tick(); await tick();
    h.ctx.finish(1, false); await tick(); await tick(); await tick();
    t('読めなかった時は窓を開かず、もう一度押すよう出す', h.opened.genofam === 0 && /家族構成図からの直しの候補の画面を読み込めませんでした。通信を確かめて、もう一度押してください。/.test(h.toasts.join()), h.toasts);
    t('読めなかった部品のタグは外す', h.appended[1].removed === true);
    h.ctx.click('gfmOpen'); await tick(); await tick();
    t('もう一度押すと読めなかった部品だけを読み直す（読めた部品は読み直さない）', names(h.appended).join() === 'geno-fam-calc.js,rm-genofam.js,rm-genofam.js', names(h.appended));
    h.ctx.finish(2, true); await tick(); await tick(); await tick();
    t('読み直せたら窓を開く', h.opened.genofam === 1);
  }
  {
    const h = harness();
    h.ctx.click('hvmOpen'); await tick();
    h.ctx.devGen++;   // 読んでいる間に端末の用途が変わった
    [0, 1].forEach((i) => h.ctx.finish(i, true)); await tick(); await tick();
    h.ctx.finish(2, true); await tick(); await tick(); await tick();
    t('読んでいる間に端末の用途が変わったら窓を開かない', h.opened.hvmed === 0);
  }
  {
    const h = harness({ role: 'field' });
    h.ctx.click('hvmOpen'); h.ctx.click('gfmOpen'); h.ctx.RmHvMed.gate(); h.ctx.RmGenoFam.gate(); await tick(); await tick();
    t('現場の端末では部品も一覧も読まず、ボタンを隠す', h.appended.length === 0 && h.rpcs.length === 0 && h.els.hvmOpen.hidden && h.els.gfmOpen.hidden, { a: h.appended.length, r: h.rpcs });
  }
  {
    const h = harness();
    h.ctx.RmHvMed.gate(); h.ctx.RmGenoFam.gate(); for (let i = 0; i < 5; i++) await tick();
    t('入口は件数を聞いてボタンを件数つきで出す（部品は読まない）', h.appended.length === 0 && h.rpcs.join() === 'hv_med_list,geno_fam_list' && !h.els.hvmOpen.hidden && /反映待ち 2/.test(h.els.hvmOpen.textContent) && /反映待ち 2/.test(h.els.gfmOpen.textContent), { r: h.rpcs, a: h.els.hvmOpen.textContent });
    t('反映に添えるメールは入口が持つ', h.ctx.RmHvMed.email() === 'clerk@example.test');
    h.ctx.RmHvMed.purge();
    t('purge でボタンを隠し、メールを捨てる', h.els.hvmOpen.hidden && h.ctx.RmHvMed.email() === '');
    t('窓の部品を読む前の close は何もせずに閉じた扱い・isOpen は窓の印で見る', h.ctx.RmHvMed.close(false) === true && h.ctx.RmHvMed.isOpen() === false);
  }
  {
    const h = harness();
    h.ctx.click('gfmOpen'); await tick();
    t('押すと「読み込んでいます」と出す', /家族構成図からの直しの候補の画面を読み込んでいます/.test(h.toasts.join()), h.toasts);
    h.ctx.fire(); await tick(); await tick();
    t('20秒待っても読めない時は知らせるが、差し込んだ部品は外さない', /読み込めませんでした/.test(h.toasts.join()) && h.appended.every((s) => !s.removed), h.toasts);
    h.ctx.click('gfmOpen'); await tick(); await tick();
    t('押し直しても同じ部品を差し込み直さない（読んでいる最中の部品を待つ）', names(h.appended).join() === 'geno-fam-calc.js', names(h.appended));
    h.ctx.finish(0, true); await tick(); await tick(); h.ctx.finish(1, true); for (let i = 0; i < 6; i++) await tick();
    t('遅れて読めたら開く', h.opened.genofam === 1, h.opened);
    h.ctx.RmLazy.mount('genofam', { open: () => { h.opened.genofam += 100; }, close: () => true, purge() {} });
    h.ctx.click('gfmOpen'); await tick();
    t('同じ部品がもう一度動いて mount しても、先に渡した方を使う', h.opened.genofam === 2 && h.ctx.RmLazy.has('genofam'), h.opened);
    t('窓の部品は2回目に動いた時は何もしない（受け口を2組付けない）', ['rm-hvmed.js', 'rm-genofam.js'].every((f) => /'use strict';\n  if \(window\.RmLazy && window\.RmLazy\.has && window\.RmLazy\.has\('(hvmed|genofam)'\)\) return;/.test(rd(f))));
  }
  {
    const h = harness();
    h.ctx.click('hvmOpen'); await tick();
    h.ctx.finish(0, true); h.ctx.finish(1, false); for (let i = 0; i < 4; i++) await tick();
    t('知らせの印の部品（hv-med-alert.js）が読めなくても窓の部品を読む', names(h.appended).join() === 'hv-med-calc.js,hv-med-alert.js,rm-hvmed.js', names(h.appended));
    h.ctx.finish(2, true); for (let i = 0; i < 5; i++) await tick();
    t('知らせの印の部品が読めなくても窓を開く（前と同じ）', h.opened.hvmed === 1 && !/読み込めませんでした/.test(h.toasts.join()), { o: h.opened, t: h.toasts });
  }
  {
    const h = harness();
    h.ctx.click('gfmOpen'); await tick();
    h.ctx.click('hvmOpen'); await tick();
    h.ctx.finish(0, true); for (let i = 0; i < 3; i++) await tick();
    const iGf = h.appended.findIndex((x) => /rm-genofam\.js/.test(x._src));
    h.ctx.finish(iGf, true); for (let i = 0; i < 5; i++) await tick();
    t('2つの窓を続けて押すと、先に押した窓は読み終えても開かない（重ねて開かない）', iGf > 0 && h.ctx.RmLazy.has('genofam') && h.opened.genofam === 0, { iGf, o: h.opened });
  }
  {
    const h = harness();
    h.ctx.click('gfmOpen'); await tick();
    h.ctx.click('gfmOpen'); await tick();   // 読んでいる間に同じボタンを押し直した
    h.ctx.finish(0, true); for (let i = 0; i < 3; i++) await tick(); h.ctx.finish(1, true); for (let i = 0; i < 5; i++) await tick();
    t('読んでいる間に同じボタンを押し直しても1回開く', h.opened.genofam === 1, h.opened);
  }
  {
    const h = harness();
    h.ctx.click('gfmOpen'); await tick();
    h.els.mHvMed.classList.add('on');   // 読んでいる間に別の窓が開いた
    h.ctx.finish(0, true); for (let i = 0; i < 3; i++) await tick(); h.ctx.finish(1, true); for (let i = 0; i < 5; i++) await tick();
    t('読んでいる間に別の窓が開いていたら重ねて開かない', h.opened.genofam === 0, h.opened);
    h.els.mHvMed.classList.remove('on');
    h.ctx.click('gfmOpen'); await tick();
    t('閉じた後にもう一度押せばすぐ開く（読み直さない）', h.opened.genofam === 1 && h.appended.length === 2, { o: h.opened, n: h.appended.length });
  }
  {
    const h = harness();
    h.ctx.click('gfmOpen'); await tick();
    h.ctx.finish(0, true); await tick(); await tick();
    h.appended[1].onload(); for (let i = 0; i < 5; i++) await tick();   // 読めたのに入口を渡さなかった
    t('読めたのに入口を渡さない時は知らせる', /読み込めませんでした/.test(h.toasts.join()) && h.opened.genofam === 0);
    h.ctx.click('gfmOpen'); await tick(); await tick();
    t('その時は次に押すと窓の部品を読み直す', names(h.appended).join() === 'geno-fam-calc.js,rm-genofam.js,rm-genofam.js', names(h.appended));
  }
  console.log('\n入居者マスタの窓の部品を開いた時だけ読む: ' + pass + ' 件合格 / ' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})();
