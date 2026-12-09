/* check/accident_period_e2e.mjs — 事故報告書の期間のまとめ（2026-12-09 本人指示）の通し試験
 *   node check/accident_period_e2e.mjs
 * 本物の Chromium で accident-report.html を開き（通信は check/fixtures/accident-report.mjs の架空の応答だけ・外へは出ない）、
 *   1. 一覧の画面の「月ごとの集計（委員会の資料）」→「期間を選ぶ」で、期間のまとめの表（件数・種別・時間帯・場所・策の実施）が出る
 *   2. 開始月・終了月を選ぶと表が変わり、逆にすると相手がそろう・12か月を超えると寄せる・直近3/6/12か月のボタン
 *   3. 再読み込みで期間のまとめに戻る（acc_view は period・期間は端末に残さない）。「1か月ごと」に戻すと月ごとの集計（acc_view は stats）
 *   4. 画面にも紙の枠にも、架空の氏名・番号・その他の文・策の文・ヒヤリの文を出さない
 *   5. 印刷の準備で紙の枠に期間のまとめが入る（施設名と印刷日の印つき）・iPhone の幅で横にはみ出さない・画面のエラー 0
 * ★架空データだけ。check/out/accident_period/ に絵を残す。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
import * as FX from './fixtures/accident-report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'accident_period'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
/* 材料の架空の氏名・番号・自由記述・策の文・担当・ヒヤリの文（集計に出てはいけない） */
const BAD = /架空 花子|見本 太郎|K00\d|見本の策|見本 職員|見本の文|見本の書き手|見本総合病院|右大腿骨/;

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  for (const rt of FX.routesFor({ log: [] })) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) if (localStorage.getItem(k) === null) localStorage.setItem(k, st[k]); }, FX.storage);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  const ready = () => page.waitForFunction(() => typeof chainState !== 'undefined' && chainState === 'ok' && typeof dbState !== 'undefined' && dbState === 'ok'
    && window.AccHy && window.AccHy.officeData().state !== 'loading', null, { timeout: 20000 });
  await page.goto(server.url + '/accident-report.html');
  await ready();

  console.log('\n— 1. 期間を選ぶ —');
  await page.click('[data-act="stats"]');
  t('集計の画面は「1か月ごと」で開く（期間の欄は隠れている）', await page.evaluate(() => !document.getElementById('a-stats').hidden && document.getElementById('a-per-grp').hidden
    && document.querySelector('[data-mode="month"]').getAttribute('aria-pressed') === 'true' && /事故の集計/.test(document.getElementById('a-stats-body').innerText)));
  await page.click('[data-act="stats-mode"][data-mode="period"]');
  const st1 = await page.evaluate(() => ({ grp: !document.getElementById('a-per-grp').hidden, mgrp: document.getElementById('a-stats-mgrp').hidden,
    pressed: document.querySelector('[data-mode="period"]').getAttribute('aria-pressed'), view: localStorage.getItem('acc_view'), from: document.getElementById('a-per-from').value, to: document.getElementById('a-per-to').value,
    exp: (function () { const to = C.addMonths(today_().slice(0, 7), -1); return [C.addMonths(to, -2), to]; })(), body: document.getElementById('a-stats-body').innerText }));
  t('「期間を選ぶ」で期間の欄が出て月の欄が隠れ、acc_view は period', st1.grp && st1.mgrp && st1.pressed === 'true' && st1.view === 'period', st1);
  t('期間の既定は前の月までの3か月', st1.from === st1.exp[0] && st1.to === st1.exp[1], st1);
  t('期間のまとめの表（件数・事故の種別・時間帯・発生場所・再発防止策の実施）が出る', /事故・ヒヤリハットのまとめ/.test(st1.body) && ['件数', '事故の種別', '時間帯', '発生場所', '再発防止策の実施'].every((x) => st1.body.indexOf(x) >= 0), st1.body.slice(0, 300));

  console.log('\n— 2. 開始月・終了月 —');
  const setMonth = async (id, v) => { await page.evaluate(([i, x]) => { const el = document.getElementById(i); el.value = x; el.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v]); };
  await setMonth('a-per-from', '2026-01'); await setMonth('a-per-to', '2026-03');
  const b2 = await page.evaluate(() => document.getElementById('a-stats-body').innerText);
  t('2026年1〜3月を選ぶと、前の期間は 2025年10〜12月・材料の事故2件が今の期間に入る', /2026年1月〜3月/.test(b2) && /前の期間＝2025年10月〜12月/.test(b2) && /事故 2件（前の期間 0件・\+2）/.test(b2), b2.slice(0, 300));
  await page.screenshot({ path: path.join(OUT, '1-period-pc.png'), fullPage: true });
  await setMonth('a-per-from', '2026-05');
  t('開始月を終了月より後にすると、終了月がそろう', await page.evaluate(() => perFrom === '2026-05' && perTo === '2026-05' && document.getElementById('a-per-to').value === '2026-05'));
  await setMonth('a-per-from', '2025-01');
  t('12か月を超えると相手を寄せる（2025-01〜2025-12）', await page.evaluate(() => perFrom === '2025-01' && perTo === '2025-12'));
  await setMonth('a-per-to', '');
  t('空・形の違う値は元の期間に戻す', await page.evaluate(() => perTo === '2025-12' && document.getElementById('a-per-to').value === '2025-12'));
  await page.click('[data-act="per-n"][data-n="12"]');
  t('「直近12か月」は前の月までの12か月', await page.evaluate(() => { const to = C.addMonths(today_().slice(0, 7), -1); return perTo === to && perFrom === C.addMonths(to, -11); }));
  await page.click('[data-act="per-n"][data-n="3"]');

  console.log('\n— 4. 氏名などを出さない（画面）—');
  await setMonth('a-per-from', '2026-01'); await setMonth('a-per-to', '2026-03');
  const body = await page.evaluate(() => document.getElementById('a-stats').innerText);
  t('画面の集計に架空の氏名・番号・自由記述・策の文・ヒヤリの文が出ない', !BAD.test(body), (body.match(BAD) || [])[0]);

  console.log('\n— 5. 紙の準備 —');
  const paper = await page.evaluate(() => { const o = statsPrintHtml_(); const d = document.createElement('div'); d.innerHTML = o; return { text: d.innerText || d.textContent, head: /data-su-print-head="name date"/.test(o), root: /ap-root/.test(o) }; });
  t('紙の枠に期間のまとめ（施設名と印刷日の印つき）が入り、氏名などは出ない', paper.root && paper.head && !BAD.test(paper.text), (paper.text.match(BAD) || [])[0]);
  t('印刷のボタンが押せる（期間が選べている）', await page.evaluate(() => !document.getElementById('a-stats-print-btn').disabled));
  /* いちばん長くなる場合（12か月・注記を全部出す）でも A4 2枚に収まること（行は選択肢の数で決まり、長さを変えるのは注記だけ） */
  const est = await page.evaluate(() => {
    const keep = window.statsPrintHtml_;
    let swapped = false;
    window.statsPrintHtml_ = () => {
      const st = C.periodStats(chains, '2025-01', '2025-12', Object.assign({}, statsOpts_(), { cap: 5000 }));
      st.notes = Object.assign({}, st.notes, { noDate: 3, cap: 5000, partial: true, future: true });
      st.unread = { acc: { cur: false, prev: true }, hy: { cur: false, prev: true } };
      const o = keep().replace(/<div class="as-root ap-root">[\s\S]*$/, C.periodHtml(st));
      swapped = /まだ来ていない月/.test(o) && /件だけを数えています/.test(o) && /6か月まで比べられます/.test(o);
      return o;
    };
    statsPrintOn = true;
    try { const r = window.SUPrint.estimate('accstats'); return r ? { pages: r.pages, fontPx: r.fontPx, need: r.needPx, avail: r.availPx, swapped: swapped } : null; }
    finally { window.statsPrintHtml_ = keep; statsPrintOn = false; }
  });
  t('いちばん長い場合（12か月・注記を全部）でも A4 2枚に収まる（字は最小の 9px より大きいまま）', !!est && est.pages <= 2 && est.swapped && est.fontPx > 9, est);

  console.log('\n— 3. 再読み込み —');
  await page.reload();
  await ready();
  await page.waitForFunction(() => sub === 'stats', null, { timeout: 15000 });
  t('再読み込みで期間のまとめに戻る（期間は既定に戻る）', await page.evaluate(() => statsMode === 'period' && !document.getElementById('a-per-grp').hidden && /事故・ヒヤリハットのまとめ/.test(document.getElementById('a-stats-body').innerText)
    && perTo === C.addMonths(today_().slice(0, 7), -1)));
  t('端末に期間を残さない', await page.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k); if (/20\d\d-\d\d/.test(v) && /per/i.test(k)) return false; } return localStorage.getItem('acc_view') === 'period'; }));
  await page.click('[data-act="stats-mode"][data-mode="month"]');
  t('「1か月ごと」に戻すと月ごとの集計（acc_view は stats）', await page.evaluate(() => localStorage.getItem('acc_view') === 'stats' && /事故の集計/.test(document.getElementById('a-stats-body').innerText) && document.getElementById('a-per-grp').hidden));

  console.log('\n— 5b. iPhone の幅 —');
  await page.click('[data-act="stats-mode"][data-mode="period"]');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(200);
  const ov = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll('#a-stats .stats-bar *').forEach((el) => { const r = el.getBoundingClientRect(); if (r.width && r.right > window.innerWidth + 1) bad.push(el.tagName + '#' + el.id + '.' + el.className); });
    const btn = [...document.querySelectorAll('#a-stats .stats-bar button, #a-stats .stats-bar input')].filter((el) => el.offsetParent && el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 60));
    return { bad, btn, docW: document.documentElement.scrollWidth, w: window.innerWidth };
  });
  t('iPhone の幅で選ぶ欄が横にはみ出さず、押す所は 44px 以上', ov.bad.length === 0 && ov.btn.length === 0, ov);
  const tb = await page.evaluate(() => { const w = document.querySelector('#a-stats-body .ap-wrap'); const th = w && w.querySelector('tbody th.as-l');
    return { page: document.documentElement.scrollWidth <= window.innerWidth + 1, scroll: !!w && getComputedStyle(w).overflowX === 'auto', thW: th ? th.getBoundingClientRect().width : 0 }; });
  t('iPhone の幅では表を枠の中で横に送り（ページは横にはみ出さない）、項目の名前の列を 8字分以上にする', tb.page && tb.scroll && tb.thW >= 100, tb);
  await page.screenshot({ path: path.join(OUT, '2-period-iphone.png'), fullPage: true });
  t('画面のエラー 0', errs.length === 0, errs);
} finally {
  await browser.close();
  await server.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
if (fail) process.exitCode = 1;
