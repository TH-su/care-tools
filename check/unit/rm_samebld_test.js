/* 入居者マスタの収支の見通しの「同一建物減算（訪問介護）が12%になった時の差の見込み」の節（rm-samebld.js・resident-master-revenue.js の revSb_）の試験（2026-12-31 新設・本人指示 2026-12-31）
   実行: node check/unit/rm_samebld_test.js
   守ること: 管理者の門（revOk_）を通り、「差の見込みを出す」を押すまで部品を読まない／見込みは収支の見通しと同じ計算（RevenueCalc.compute・利用した月）の訪問の分
     ／今の率が読めない・15% の時は差を出さない／氏名を出さない／端末・console・通信・書き込みの道を持たない／印刷に出ない
   本物の画面での動きは check/revenue_e2e.mjs の21。★氏名・金額はすべて架空。期待値は手で出した値。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { masterJs } = require('../master-page.cjs');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const JS = masterJs();
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; process.stdout.write('  ✓ ' + n + '\n'); } else { fail++; process.stdout.write('  ✗ ' + n + (info === undefined ? '' : ' → ' + JSON.stringify(info).slice(0, 900)) + '\n'); } };
const tick = () => new Promise((r) => setTimeout(r, 5));
const fn = (name) => { const a = JS.indexOf('\nfunction ' + name + '(') + 1; return JS.slice(a, JS.indexOf('\n}', a) + 2); };

/* 4名（架空）: 甲＝訪問だけ・乙＝訪問と通所が半々・丙＝分けられない・丁＝これから入居。限度額 12,000 − 差し引く 2,000 ＝ 1万単位 × 10円 ＝ 1か月 10万円 */
const PEOPLE = [['k1', '架空 甲', '2025-01-10', 1], ['k2', '架空 乙', '2025-01-10', 0.5], ['k3', '架空 丙', '2025-01-10', null], ['k4', '架空 丁', '2027-02-01', 1]];
function harness(o) {
  o = Object.assign({ ok: true, pct: 10 }, o);
  const held = [], loaded = [], notes = [], toasts = [];
  const node = (id) => ({ id, innerHTML: '', _t: '', get textContent() { return this._t; }, set textContent(v) { this._t = v; this.innerHTML = ''; }, disabled: false, focus() {}, contains: () => false, querySelector(q) { return this.innerHTML.includes('id="' + q.slice(1) + '"') ? {} : null; } });
  const els = { revSb: node('revSb'), sbOpen: node('sbOpen'), revSbH: node('revSbH') };
  const ctx = {
    Promise, Date, devGen: 0, curView: 'rev', st: { ok: o.ok }, revOk_: () => ctx.st.ok, revToday_: () => '2026-12-31', bkRows: o.bk === undefined ? [] : o.bk, bkErr: '',
    roster: PEOPLE.map(([id, name]) => ({ id, name, careLevel: (o.level || {})[id] || '要介護1', active: true })).concat([{ id: 'k5', name: '架空 戊', careLevel: '要介護1', active: false }]),
    bkOf: (r) => ({ admissionDate: (PEOPLE.find((x) => x[0] === r.id) || [])[2] || '2025-01-10', dischargeDate: (o.leave || {})[r.id] || '' }), _ymd: (v) => v || '',
    revShareOf_: (r) => (PEOPLE.find((x) => x[0] === r.id) || [0, 0, 0, 1])[3], revLimits_: () => ({ limits: { '要介護1': 12000, '要支援2': 7000 }, feePerUnit: 10, fromSchedule: true }),
    REV: { st: o.absent ? { k1: { ab: [{ from: '2026-12-20', to: '' }] } } : {}, params: { deduct: 2000, cutoff: 5, lag: 2 }, ui: { openHosp: o.openHosp || 'auto' }, csMsg: o.csMsg || '', ptrDown: false },
    csDouitsu_: o.pct === 'none' ? null : { pct: o.pct }, rmNote_: (w) => notes.push(w), toast: (m) => toasts.push(m), $: (id) => els[id] || null,
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), document: { activeElement: null }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(rd('revenue-calc.js'), ctx);
  ctx.RmLazy = { loadFile: (s) => { loaded.push(s.split('?')[0]); if (o.hold) return new Promise((ok) => { held.push(() => { vm.runInContext(rd(s.split('?')[0]), ctx); ok(); }); }); if (o.offline) return Promise.reject(new Error('x')); vm.runInContext(rd(s.split('?')[0]), ctx); return Promise.resolve(); } };
  vm.runInContext(fn('revSb_'), ctx);
  const text = () => els.revSb.innerHTML.replace(/<\/(p|tr|h2|caption|th|td)>/g, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  return { ctx, els, held, loaded, notes, toasts, text, open: async () => { ctx.revSb_('open'); await tick(); } };
}

(async () => {
  let h = harness({ ok: false }); await h.open(); h.ctx.revSb_(); h.ctx.revSb_('force'); await tick();
  t('管理者の門を通らなければ、押しても部品を読まず、何も出さない', h.loaded.length === 0 && h.els.revSb.innerHTML === '', h.loaded);
  h = harness(); h.ctx.revSb_(); h.ctx.revSb_('force'); await tick();
  t('管理者でも、押すまでは（描き直し・取り直しでも）部品を読まない', h.loaded.length === 0 && h.els.revSb.innerHTML === '', h.loaded);
  await h.open();
  t('押すと画面の部品と計算の部品を読んで出す', h.loaded.join() === 'rm-samebld.js,samebld-diff-calc.js' && /週間計画の単位の計算に今入っている率：−10% /.test(h.text()), [h.loaded, h.text()]);
  /* 甲 100,000 ＋ 乙 50,000 ＝ 150,000 → 2% ＝ 3,000。6か月 900,000・18,000 */
  t('訪問の分だけを足し、減る額をマイナスで出す（合計・平均も）', /2027年4月 150,000 −3,000 /.test(h.text()) && /2027年9月 150,000 −3,000 /.test(h.text()) && /6か月の合計 900,000 −18,000 1か月の平均 150,000 −3,000 /.test(h.text()), h.text());
  t('適用期間・判定期間・計算書の期限を出す', /適用期間 2027年4月〜2027年9月（後期の判定期間 2026\/9\/1〜2027\/2\/28・計算書の期限 2027\/3\/15）/.test(h.text()));
  t('分けられない方の数を知らせ、氏名は出さない', /訪問・通所に分けられない方 1名は入れていません/.test(h.text()) && !/架空/.test(h.els.revSb.innerHTML));
  t('決まった注記を出す', ['収支の見通しと同じ数え方の概算です（限度額−差し引く単位×1単位の円のうち訪問の分）。処遇改善加算の減りは入っていません', '12%になるのは、判定期間の割合が90%以上で、正当な理由が無い時だけです。割合はワークスケジュールの設定の『同一建物減算の割合』で数えます', 'この画面は請求の中身も週間計画の設定も変えません'].every((x) => h.text().includes(x)));
  h.ctx.st.ok = false; h.ctx.RmSameBld.purge();
  t('ログインが替わって捨てると、中身が消え、管理者に戻っても押すまで出さない', h.els.revSb.innerHTML === '' && (h.ctx.st.ok = true) && (h.ctx.revSb_(), h.els.revSb.innerHTML === ''));

  for (const [n, k] of [['画面の部品', 0], ['計算の部品', 1]]) {
    h = harness({ hold: true }); await h.open();
    if (k) { h.held[0](); await tick(); }
    h.ctx.st.ok = false; if (h.ctx.RmSameBld) h.ctx.RmSameBld.purge(); h.held[k](); await tick();
    t('押してから' + n + 'が届くまでに権限が外れたら、届いても出さない', h.held.length === k + 1 && h.els.revSb.innerHTML === '' && h.loaded.length === k + 1, [h.loaded, h.text()]);
  }
  h = harness({ hold: true }); await h.open(); h.held[0](); await tick(); h.held[1](); await tick();
  t('（対）権限がそのままなら、遅れて届いても出す', /2027年4月 150,000 −3,000 /.test(h.text()), h.text());

  h = harness({ leave: { k1: '2027-06-15' } }); await h.open();
  t('退去の予定がある方は、退去日までの日割りで数える', /2027年6月 100,000 −2,000 2027年7月 50,000 −1,000 /.test(h.text()), h.text());
  t('要支援の方がいない時は、総合事業の注記を出さない', !/総合事業/.test(h.text()));
  /* 乙が要支援2: 甲の 100,000 だけが残る。丙も要支援2なら、分けられない方でなく要支援の方に数える */
  h = harness({ level: { k2: '要支援2' } }); await h.open();
  t('要支援の方の訪問（総合事業）は足さず、人数を知らせる', /2027年4月 100,000 −2,000 /.test(h.text()) && /6か月の合計 600,000 −12,000 /.test(h.text()) && /要支援の方（総合事業）1名は入れていません/.test(h.text()) && /分けられない方 1名/.test(h.text()), h.text());
  h = harness({ level: { k2: '要支援2', k3: '要支援2' } }); await h.open();
  t('訪問・通所に分けられない要支援の方は、要支援の方にだけ数える', /要支援の方（総合事業）2名は入れていません/.test(h.text()) && !/分けられない方/.test(h.text()), h.text());
  h = harness({ level: { k2: '不明' } }); await h.open();
  t('介護度の分からない方は足さず、人数を知らせる', /2027年4月 100,000 −2,000 /.test(h.text()) && /介護度の分からない方 1名は0円で数えています/.test(h.text()) && !/総合事業/.test(h.text()), h.text());
  h = harness({ absent: true }); await h.open();
  t('今入院中の方は、適用期間には戻っているとみなす', /2027年4月 150,000 /.test(h.text()) && /戻っているとみなしています/.test(h.text()));
  h = harness({ absent: true, openHosp: 'open' }); await h.open();
  t('収支の見通しで「戻らない」を選んでいる時は、入院中の方を数えない', /2027年4月 50,000 /.test(h.text()) && /戻らないとみなしています/.test(h.text()));

  h = harness({ pct: 0 }); await h.open();
  t('設定が「なし」なら12ポイント分の差と、請求を確かめる文を出す', /今入っている率：なし（対象外） /.test(h.text()) && /2027年4月 150,000 −18,000 /.test(h.text()) && /週間計画の設定は『なし』です。請求で減算が入っているかを確かめてください/.test(h.text()), h.text());
  h = harness({ pct: 15 }); await h.open();
  t('設定が15%なら差を出さず、12%の対象にならないと出す', /−15%（月50人以上）/.test(h.text()) && /今の設定は −15% です（12%の対象になりません）/.test(h.text()) && !/<table/.test(h.els.revSb.innerHTML), h.text());
  h = harness({ pct: null }); await h.open();
  t('設定が読めない時は「読めませんでした」と出し、差を出さない', /今入っている率：読めませんでした /.test(h.text()) && !/<table/.test(h.els.revSb.innerHTML), h.text());
  h = harness({ pct: 'none', csMsg: '架空の失敗' }); await h.open();
  t('週間計画ごと読めない時も同じ', /読めませんでした/.test(h.text()) && !/<table/.test(h.els.revSb.innerHTML), h.text());
  h = harness({ pct: 'none' }); await h.open();
  t('まだ読んでいる間は、読めなかったと言わない', /週間計画を読んでいます/.test(h.text()) && !/読めませんでした/.test(h.text()), h.text());
  h = harness({ offline: true }); await h.open();
  t('部品を読めない時は知らせて記録し、もう一度押せる', h.toasts.length === 1 && h.notes.length === 1 && !h.els.sbOpen.disabled && h.els.sbOpen.textContent === '差の見込みを出す');

  /* 週間計画の応答から率を読む */
  const pc = vm.runInNewContext('(' + fn('revDouitsuPct_') + ')'), of = (v) => pc({ office: { visitAddons: { douitsuGensan: v } } });
  t('率: 0・10・15・文字の "10" を読む', JSON.stringify([0, 10, 15, '10'].map(of)) === '[0,10,15,10]');
  t('率: 欄が無い時は週間計画の単位の計算と同じ0・設定ごと無い／崩れた値は null', pc({ office: { visitAddons: {} } }) === 0 && [null, {}, { office: {} }].every((d) => pc(d) === null) && ['x', -1, 100, NaN].every((v) => of(v) === null));

  const code = (rd('rm-samebld.js') + rd('samebld-diff-calc.js') + fn('revSb_')).replace(/\/\*[\s\S]*?\*\//g, '');
  t('端末・住所・console・通信・書き込みの道を持たない', !/localStorage|sessionStorage|indexedDB|cookie|console\.|fetch\(|XMLHttpRequest|\.rpc\(|SUKv|SUSup|su-ai|history\.|clipboard|print\(/.test(code));
  t('ログインが替わった時・端末の用途が変わった時（revPurge_）に捨てる', /RmSameBld\.purge\(\)/.test(fn('revPurge_') + JS.match(/function revPurge_\(\)\{.*/)[0]) && /csDouitsu_=null/.test(JS.match(/function revPurge_\(\)\{.*/)[0]));
  t('節は収支の見通しの中（印刷では .rev ごと消える）', /<div class="rev" id="revRoot">[\s\S]*?<section id="revSb"/.test(fn('revHtml')) && /@media print\{ \.rev\{display:none!important\} \}/.test(rd('resident-master.css')));
  t('画面は最初から部品を読まない・公開の許可がある', !/samebld/.test(rd('resident-master.html')) && /^!\/rm-samebld\.js$/m.test(rd('.gitignore')) && /^!\/samebld-diff-calc\.js$/m.test(rd('.gitignore')));
  process.stdout.write('\n合格 ' + pass + ' / 不合格 ' + fail + '\n');
  process.exit(fail ? 1 : 0);
})();
