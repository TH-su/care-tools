/* 入居者マスタの収支の見通しの「改定のもしも」の節（rm-moshimo.js・resident-master-revenue.js の revMs_）の試験（2027-01-02 新設・本人指示 2027-01-02）
   実行: node check/unit/rm_moshimo_test.js
   守ること: 管理者の門（revOk_）を通り、「もしもを入れる」を押すまで部品を読まない／「仮の値（告示前）」と大きく出す／4〜5月には仮の値を掛けず、12%になった時の差を並べる
     ／仮の値を端末・通信・記録に残さない（保存しない・報酬マスタに入れない）／告示の値が入った後は仮の値の欄を出さない／氏名を出さない／印刷に出ない
   ★氏名・金額はすべて架空。期待値は手で出した値。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { masterJs } = require('../master-page.cjs');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const JS = masterJs();
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; process.stdout.write('  ✓ ' + n + '\n'); } else { fail++; process.stdout.write('  ✗ ' + n + (info === undefined ? '' : ' → ' + JSON.stringify(info).slice(0, 1200)) + '\n'); } };
const tick = () => new Promise((r) => setTimeout(r, 5));
const fn = (name) => { const a = JS.indexOf('\nfunction ' + name + '(') + 1; return JS.slice(a, JS.indexOf('\n}', a) + 2); };

/* 4名（架空）: 甲＝訪問だけ・乙＝訪問と通所が半々・丙＝分けられない・丁＝これから入居。限度額 12,000 − 差し引く 2,000 ＝ 1万単位 × 10円 ＝ 1か月 10万円
   → 訪問 150,000・通所 50,000・分けられない 100,000（1か月 300,000） */
const PEOPLE = [['k1', '架空 甲', '2025-01-10', 1], ['k2', '架空 乙', '2025-01-10', 0.5], ['k3', '架空 丙', '2025-01-10', null], ['k4', '架空 丁', '2027-02-01', 1]];
function harness(o) {
  o = Object.assign({ ok: true, pct: 10, today: '2027-01-02' }, o);
  const held = [], loaded = [], notes = [], toasts = [];
  const node = (id) => ({ id, innerHTML: '', _t: '', get textContent() { return this._t; }, set textContent(v) { this._t = v; this.innerHTML = ''; }, disabled: false, focus() {}, contains: () => false, querySelector(q) { return this.innerHTML.includes('id="' + q.slice(1) + '"') ? {} : null; } });
  const els = { revMs: node('revMs'), msOpen: node('msOpen'), revMsH: node('revMsH'), msOut: node('msOut') };
  for (const k of ['visit', 'day', 'sogo', 'other']) { els['msIn_' + k] = Object.assign(node('msIn_' + k), { value: '', inv: false, setAttribute() { this.inv = true; }, removeAttribute() { this.inv = false; } }); els['msBad_' + k] = node('msBad_' + k); }
  const ctx = {
    Promise, Date, devGen: 0, curView: 'rev', st: { ok: o.ok }, revOk_: () => ctx.st.ok, revToday_: () => o.today, bkRows: [], bkErr: '',
    roster: PEOPLE.map(([id, name]) => ({ id, name, careLevel: (o.level || {})[id] || '要介護1', active: true })),
    bkOf: (r) => ({ admissionDate: (PEOPLE.find((x) => x[0] === r.id) || [])[2], dischargeDate: '' }), _ymd: (v) => v || '',
    revShareOf_: (r) => (PEOPLE.find((x) => x[0] === r.id) || [0, 0, 0, 1])[3], revLimits_: () => ({ limits: { '要介護1': 12000, '要支援2': 7000 }, feePerUnit: 10, fromSchedule: true }),
    REV: { st: {}, params: { deduct: 2000, cutoff: 5, lag: 2 }, ui: { openHosp: 'auto' }, csMsg: '', ptrDown: false },
    csDouitsu_: o.pct === 'none' ? null : { pct: o.pct }, rmNote_: (w, e) => notes.push([w, e]), toast: (m) => toasts.push(m), $: (id) => els[id] || null,
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), document: { activeElement: null }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(rd('revenue-calc.js'), ctx);
  const run = (s) => { const f = s.split('?')[0]; vm.runInContext(rd(f), ctx); if (f === 'rate-versions.js' && o.national) ctx.SURateVersions = { NATIONAL: [{}] }; };
  ctx.RmLazy = { loadFile: (s) => { loaded.push(s.split('?')[0]); if (o.hold) return new Promise((ok) => { held.push(() => { run(s); ok(); }); }); if (o.offline) return Promise.reject(new Error('x')); run(s); return Promise.resolve(); } };
  vm.runInContext(fn('revMs_'), ctx);
  const text = () => (els.revMs.innerHTML + ' ' + (els.revMs.innerHTML ? els.msOut.innerHTML : '')).replace(/<\/(p|tr|h2|caption|th|td|label|button)>/g, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  return { ctx, els, held, loaded, notes, toasts, text, open: async () => { ctx.revMs_('open'); await tick(); await tick(); }, set: (k, v) => ctx.RmMoshimo.act('in', { getAttribute: () => k, value: v }), pre: (v) => ctx.RmMoshimo.act('pre', { getAttribute: () => String(v) }) };
}

(async () => {
  let h = harness({ ok: false }); await h.open(); h.ctx.revMs_(); h.ctx.revMs_('force'); await tick();
  t('管理者の門を通らなければ、押しても部品を読まず、何も出さない', h.loaded.length === 0 && h.els.revMs.innerHTML === '', h.loaded);
  h = harness(); h.ctx.revMs_(); h.ctx.revMs_('force'); await tick();
  t('管理者でも、押すまでは（描き直し・取り直しでも）部品を読まない', h.loaded.length === 0 && h.els.revMs.innerHTML === '', h.loaded);
  await h.open();
  t('押すと画面の部品と計算の部品を読んで出す', h.loaded.join() === 'rm-moshimo.js,kaitei-moshimo-calc.js,samebld-diff-calc.js,rate-versions.js' && /改定のもしも（令和9年6月から後の介護報酬の見込み）/.test(h.text()), [h.loaded, h.text()]);
  t('「仮の値（告示前）」を大きく出し、告示の値でないこと・保存されないこと・請求を変えないことを出す', /<p class="kmo-big">仮の値（告示前）<\/p>/.test(h.els.revMs.innerHTML) && /告示・通知の値ではありません。保存されず、画面を閉じると消えます。報酬マスタ・週間計画・請求の中身は変わりません。/.test(h.text()), h.text());
  t('上がるか下がるかは決まっていないと出す（下がると言い切らない）', /上がるか下がるかは決まっていません/.test(h.text()) && !/下がります|減ります/.test(h.text()));
  t('入れる前は差が0で、入れるよう促す', /2027年6月 300,000 0 300,000 /.test(h.text()) && /増減がまだ入っていないので、差は0です/.test(h.text()), h.text());
  /* 4〜5月: 訪問 150,000 の 10%→12% は −3,000 */
  t('4〜5月は今の減算のままで、12%になった時の差を並べる', /2027年4月〜2027年5月（今の減算のまま・仮の値は掛けません） 2027年4月 300,000 12%になった時 −3,000 — 2027年5月 300,000 12%になった時 −3,000 — /.test(h.text()), h.text());
  h.pre(-10);
  /* 6月から後: 訪問 150,000 × −10% ＝ −15,000。12か月 ＝ 3,600,000・−180,000 */
  t('見本の −10% を押すと、訪問介護（同じ建物の方）にだけ入り、6月から後の差を出す', h.els.msIn_visit.value === '-10' && /2027年6月から後（新しい区分・仮の値（告示前）） 2027年6月 300,000 −15,000 285,000 /.test(h.text()) && /2028年5月 300,000 −15,000 285,000 /.test(h.text()), h.text());
  t('合計と平均に「仮の値（告示前）」を付けて出す', /12か月の合計（仮の値（告示前）） 3,600,000 −180,000 3,420,000 1か月の平均 300,000 −15,000 285,000 /.test(h.text()), h.text());
  t('見本を押しても、4〜5月は変わらない', /2027年4月 300,000 12%になった時 −3,000 — /.test(h.text()));
  h.set('day', '＋５'); h.set('other', '▲20');
  /* 通所 50,000 × +5% ＝ +2,500・分けられない 100,000 × −20% ＝ −20,000 → 1か月 −32,500 */
  t('項目ごとに入れた値で数える（全角・▲ も読む・増える値は + で出す）', /2027年6月 300,000 −32,500 267,500 /.test(h.text()) && /通所介護（同じ建物の方） \+5% 600,000 \+30,000 /.test(h.text()) && /訪問・通所に分けられない方 −20% 1,200,000 −240,000 /.test(h.text()), h.text());
  h.set('visit', '-60');
  t('幅の外・読めない値は、見込みを出さずに知らせる（0 とみなさない）', /−50〜\+50 の数で入れてください/.test(h.els.msBad_visit.textContent) && h.els.msIn_visit.inv && h.els.msBad_day.textContent === '' && /読めない値があるため、見込みは出していません/.test(h.text()) && !/<table/.test(h.els.msOut.innerHTML), h.text());
  h.ctx.RmMoshimo.act('clear', { getAttribute: () => '' });
  t('「全部0に戻す」で差が0に戻る', /2027年6月 300,000 0 300,000 /.test(h.text()) && h.els.msIn_visit.value === '' && !h.els.msIn_visit.inv && h.els.msBad_visit.textContent === '');
  t('氏名を出さない・入っていない物を出す', !/架空/.test(h.els.revMs.innerHTML) && /入っていない物：訪問介護（在宅の方）・通所介護（外から通う方・送迎をしない方）・処遇改善加算/.test(h.text()));
  h.set('visit', '<b>x'); h.els.revMs.innerHTML = ''; h.ctx.RmMoshimo.show();
  t('入れた文字はそのまま画面に出さない（欄を作り直す時も esc）', !/<b>x/.test(h.els.revMs.innerHTML) && /value="&lt;b&gt;x"/.test(h.els.revMs.innerHTML));
  const keep = h.els.revMs.innerHTML; h.set('visit', '-10'); h.set('day', '-5');
  t('値を入れても入力欄は作り直さない（Tab の移り先・打っている途中の文字を消さない）', h.els.revMs.innerHTML === keep && /2027年6月 300,000 −17,500 282,500 /.test(h.text()), h.text());
  h.ctx.document.activeElement = h.els.msIn_day; h.els.msIn_day.value = '-5x'; h.ctx.RmMoshimo.show();
  t('打っている途中の欄の文字は、描き直しで書き換えない', h.els.msIn_day.value === '-5x');
  h.ctx.document.activeElement = null;
  h.set('visit', '-10'); h.ctx.st.ok = false; h.ctx.RmMoshimo.purge();
  t('ログインが替わって捨てると、中身と仮の値が消え、管理者に戻って開いても前の値が残らない', h.els.revMs.innerHTML === '' && (h.ctx.st.ok = true) && (h.ctx.revMs_(), h.els.revMs.innerHTML === '') && (await h.open(), h.els.msIn_visit.value === '' && !/value="-10"/.test(h.els.revMs.innerHTML) && /2027年6月 300,000 0 /.test(h.text())), h.text());
  h.ctx.st.ok = false; h.set('visit', '-10'); h.ctx.st.ok = true; h.ctx.RmMoshimo.show();
  t('権限が外れている間の入力は受けない', h.els.msIn_visit.value === '' && /2027年6月 300,000 0 /.test(h.text()));

  h = harness({ national: true }); await h.open();
  t('告示の値がアプリに入った後は、仮の値の欄を出さず、告示の値で数えると出す', /告示の値がアプリに入りました。仮の値を入れる欄は止めています（仮の値では数えません・告示の値で数えます）。/.test(h.text()) && !/<input|<table|data-ms/.test(h.els.revMs.innerHTML), h.text());
  h = harness({ pct: 12 }); await h.open();
  t('今の率がもう12%以上・読めない時は、4〜5月の差を「—」で出し、上の節を案内する', /2027年4月 300,000 — — /.test(h.text()) && /2027年4月〜2027年5月は今の減算のままです。12%になった時の差は、上の「同一建物減算（訪問介護）が12%になった時の差の見込み」の節で見られます/.test(h.text()), h.text());
  h = harness({ pct: 'none' }); await h.open();
  t('率が読めない時も同じ（推測で埋めない）', /2027年4月 300,000 — — /.test(h.text()));
  h = harness({ pct: 0 }); await h.open();
  t('今の率が「なし」の時は、「なし」から12%になった時の差を出す', /2027年4月 300,000 12%になった時 −18,000 — /.test(h.text()) && /今の 「なし」 から −12%/.test(h.text()), h.text());
  h = harness({ today: '2027-03-16' }); await h.open();
  t('計算書の期限（3/15）を過ぎた後は、4〜5月の12%の差を出さない（もう決まっているため）', /2027年4月 400,000 — — /.test(h.text()) && !/12%になった時 −/.test(h.text()), h.text());
  h = harness({ today: '2027-05-20' }); await h.open();
  t('5月に開くと、5月だけを「今の減算のまま」に出し、文も5月と書く', /2027年5月（今の減算のまま・仮の値は掛けません）/.test(h.text()) && /2027年5月は今の減算のままです/.test(h.text()) && !/4〜5月|2027年4月/.test(h.text()), h.text());
  h = harness({ today: '2028-06-01' }); await h.open();
  t('6月から後の12か月を過ぎた後は、数えないと出す（取り直しを促さない）', /12か月を過ぎたため、この節では数えません/.test(h.text()) && !/最新に取り直す/.test(h.text()), h.text());
  /* 丁（2027-02-01 入居・訪問だけ）も在籍: 訪問 250,000 × −5% ＝ −12,500 */
  h = harness({ today: '2027-07-10' }); await h.open(); h.pre(-5);
  t('6月を過ぎた後に開くと、今月から出し、4〜5月の段は出さない', !/今の減算のまま/.test(h.text()) && /2027年7月から後（新しい区分・仮の値（告示前）） 2027年7月 400,000 −12,500 387,500 /.test(h.text()) && /11か月の合計/.test(h.text()), h.text());
  h = harness({ level: { k2: '要支援2' } }); await h.open(); h.set('sogo', '-10');
  /* 乙が要支援2: 限度額 7,000 − 2,000 ＝ 5,000 単位 × 10 ＝ 50,000 が総合事業へ。訪問は甲の 100,000 */
  t('要支援の方は総合事業の項目に入れ、訪問介護に足さない', /総合事業（要支援の方） −10% 600,000 −60,000 /.test(h.text()) && /訪問介護（同じ建物の方） 0% 1,200,000 0 /.test(h.text()), h.text());
  h = harness({ offline: true }); await h.open();
  t('部品を読めない時は知らせて記録し、もう一度押せる', h.toasts.length === 1 && h.notes.length === 1 && !h.els.msOpen.disabled && h.els.msOpen.textContent === 'もしもを入れる');
  for (const k of [0, 1, 3]) {
    h = harness({ hold: true }); h.ctx.revMs_('open'); await tick();
    for (let i = 0; i < k; i++) { h.held[i](); await tick(); }
    h.ctx.st.ok = false; if (h.ctx.RmMoshimo) h.ctx.RmMoshimo.purge();
    for (let i = k; i < 4 && h.held[i]; i++) { h.held[i](); await tick(); }
    t('押してから部品（' + (k + 1) + '本目）が届くまでに権限が外れたら、届いても出さない', h.els.revMs.innerHTML === '', h.text());
  }

  const code = (rd('rm-moshimo.js') + rd('kaitei-moshimo-calc.js') + fn('revMs_')).replace(/\/\*[\s\S]*?\*\//g, '');
  t('仮の値を残す道・送る道を持たない（端末・住所・console・通信・書き込み・報酬マスタ・印刷）', !/localStorage|sessionStorage|indexedDB|cookie|console\.|fetch\(|XMLHttpRequest|\.rpc\(|SUKv|SUSup|su-ai|history\.|clipboard|print\(|rateMaster|csRateMaster_|kvPut|revSaveUi_/.test(code));
  t('記録（note）へ渡すのは失敗の種類だけ（仮の値・金額を渡さない）', /rmNote_\('改定のもしも（' \+ where \+ '）', \{ code: e && \(e\.code \|\| e\.name\), message: '出せませんでした' \}\)/.test(rd('rm-moshimo.js')) && (rd('rm-moshimo.js').match(/rmNote_\(/g) || []).length === 1);
  const vOf = (f, src) => (rd(src).match(new RegExp(f.replace(/\./g, '\\.') + '\\?v=([0-9.-]+)')) || [])[1];
  t('後から読む部品の版は、ほかの画面・部品と同じ（上げ忘れると古い控えを読むため）', vOf('rate-versions.js', 'rm-moshimo.js') === vOf('rate-versions.js', 'care-schedule.html') && vOf('samebld-diff-calc.js', 'rm-moshimo.js') === vOf('samebld-diff-calc.js', 'rm-samebld.js') && vOf('kaitei-moshimo-calc.js', 'rm-moshimo.js') === require(path.join(ROOT, 'kaitei-moshimo-calc.js')).VERSION && !!vOf('rm-moshimo.js', 'resident-master-revenue.js'));
  t('告示の値の有無は、国の値の行（rate-versions.js の NATIONAL）で決める', /SURateVersions/.test(code) && /NATIONAL\.length/.test(code));
  t('ログインが替わった時・端末の用途が変わった時（revPurge_）に捨てる', /RmMoshimo\.purge\(\)/.test(JS.match(/function revPurge_\(\)\{.*/)[0]));
  t('節は収支の見通しの中で、同一建物減算の節のすぐ下（印刷では .rev ごと消える）', /<section id="revSb"[\s\S]*?<\/section><section id="revMs" class="rev-vac"/.test(fn('revHtml')) && /@media print\{ \.rev\{display:none!important\} \}/.test(rd('resident-master.css')));
  t('押す前の節にも「仮の値（告示前）」「保存しません」と出す', /仮の値（告示前）を人がその場で入れて数えます。保存しません。/.test(fn('revHtml')));
  t('画面は最初から部品を読まない・公開の許可がある', !/moshimo/.test(rd('resident-master.html')) && /^!\/rm-moshimo\.js$/m.test(rd('.gitignore')) && /^!\/kaitei-moshimo-calc\.js$/m.test(rd('.gitignore')));
  t('見た目は節の箱の id の中だけで書く', (rd('resident-master.css').match(/\.kmo-/) && rd('resident-master.css').match(/^[^\n{]*\.kmo-[^\n{]*\{/gm) || []).every((l) => /#revMs /.test(l)));
  process.stdout.write('\n合格 ' + pass + ' / 不合格 ' + fail + '\n');
  process.exit(fail ? 1 : 0);
})();
