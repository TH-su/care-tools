/* check/accident_measures_e2e.mjs — 事故報告書の再発防止策の実施の記録（2026-12-07 本人指示）の通し試験
 *   node check/accident_measures_e2e.mjs
 * 本物の Chromium で accident-report.html を開き（通信は check/fixtures/accident-report.mjs の架空の応答だけ・外へは出ない）、
 *   1. 一覧の画面の「提出の期限・再発防止策」に、最終報告の策の期限切れの行が出る（押すと最終報告を開く）
 *   2. 最終報告では策の入力欄が出て、策を足す・書く・実施した日に今日を入れる・保存すると、保存の本文の data.measures に入る
 *      （入力の焦点は打っている間に動かない）。第1報では入力欄の代わりに案内を出す
 *   3. メニューの札の控え（acc_menu_due）に策の日付（mDue・mRev）だけが入る（策の文・担当・氏名は入らない）
 *   4. 月ごとの集計に「策の実施率」と「同じ方の同じ種類の再発」が出る
 *   5. 画面のエラー 0
 *   6. 策の効き目（2026-12-18）: 一覧の画面の「見直す策（事故防止委員会の議題の候補）」・控えの mEff・期間のまとめの「策の効き目」
 * ★架空データだけ。check/out/accident_measures/ に絵を残す。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
import * as FX from './fixtures/accident-report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'accident_measures'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
const FINAL = 'a0000000-0000-4000-8000-000000000002', FIRST = 'a0000000-0000-4000-8000-000000000001';

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  const log = [];
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  for (const rt of FX.routesFor({ log })) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, FX.storage);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(server.url + '/accident-report.html');
  await page.waitForFunction(() => typeof chainState !== 'undefined' && chainState === 'ok' && typeof dbState !== 'undefined' && dbState === 'ok', null, { timeout: 20000 });

  console.log('\n— 1. 一覧の画面の策の行 —');
  const due = await page.evaluate(() => document.getElementById('a-due').innerText);
  t('「再発防止策（期限切れ・見直しの時期）」の見出しと、期限切れの策の行（策の文・担当・期限）', /再発防止策（期限切れ・見直しの時期）/.test(due) && /ベッドの高さを直す/.test(due) && /期限切れ（期限 3\/25/.test(due) && /担当 見本 職員/.test(due), due);
  t('実施済み・見直し済みの策は出さない', !/夜の巡回/.test(due) && /靴を替える/.test(due) && /見直しの時期（5\/2から）/.test(due), due);
  await page.screenshot({ path: path.join(OUT, '1-home.png'), fullPage: true });

  console.log('\n— 3. メニューの札の控え —');
  const md = await page.evaluate(() => localStorage.getItem('acc_menu_due'));
  let mo = null; try { mo = JSON.parse(md); } catch (e) { mo = null; }
  t('控えに策の期限と見直しの日の日付だけが入る', mo && JSON.stringify(mo.mDue) === '["2026-03-25"]' && JSON.stringify(mo.mRev) === '["2026-05-02"]', md);
  t('控えに策の文・担当・氏名・番号は入らない', md && !/見本|架空|K00|a0000/.test(md), md);

  console.log('\n— 2. 最終報告の策の入力 —');
  await page.click('#a-due [data-aid="' + FINAL + '"]');
  await page.waitForFunction((id) => typeof draft !== 'undefined' && draft && String(draft.id) === id && !loading, FINAL, { timeout: 15000 });
  t('保存した策が入力欄に入る（3つ・状態の文つき）', await page.evaluate(() => document.querySelectorAll('#a-meas .ms-i').length === 3 && document.getElementById('m-text-1').value === '見本の策。ベッドの高さを直す'
    && /期限切れ/.test(document.querySelector('[data-mst="1"]').textContent) && /見直し済み/.test(document.querySelector('[data-mst="0"]').textContent)));
  t('開いただけでは「保存していない変更」にならない', await page.evaluate(() => !isDirty_()));
  await page.click('#a-meas [data-act="m-add"]');
  t('「策を足す」で4つ目の欄ができ、焦点がその欄に移る', await page.evaluate(() => document.querySelectorAll('#a-meas .ms-i').length === 4 && document.activeElement && document.activeElement.id === 'm-text-3'));
  await page.keyboard.type('見本の策。手すりを付ける');
  t('打っている間に焦点が動かない（描き直さない）', await page.evaluate(() => document.activeElement && document.activeElement.id === 'm-text-3' && draft.data.measures[3].text === '見本の策。手すりを付ける'));
  await page.fill('#m-owner-3', '見本 担当');
  await page.fill('#m-due-3', '2026-12-20');
  await page.click('[data-act="m-today"][data-mi="1"][data-mk="doneOn"]');
  t('実施した日の「今日」で今日が入り、状態が「実施済み」に変わる', await page.evaluate(() => draft.data.measures[1].doneOn === today_() && /実施済み/.test(document.querySelector('[data-mst="1"]').textContent)));
  t('書いたら「保存していない変更があります」', await page.evaluate(() => isDirty_() && /保存していない変更/.test(document.getElementById('a-state').textContent)));
  await page.screenshot({ path: path.join(OUT, '2-final-form.png'), fullPage: false, clip: await page.evaluate(() => { const r = document.getElementById('a-meas').getBoundingClientRect(); window.scrollBy(0, r.top - 80); const q = document.getElementById('a-meas').getBoundingClientRect(); return { x: Math.max(0, q.left - 10), y: Math.max(0, q.top - 10), width: Math.min(q.width + 20, 1400), height: Math.min(q.height + 20, 1000) }; }) });
  log.length = 0;
  await page.click('#a-save');
  await page.waitForFunction(() => !isDirty_() && !saving, null, { timeout: 15000 });
  const saved = log.filter((x) => x.name === 'acc_save').pop();
  const sm = saved && saved.body && saved.body.p_row && saved.body.p_row.data && saved.body.p_row.data.measures;
  t('保存の本文の data.measures に4つの策が入る（空の欄は持たない）', Array.isArray(sm) && sm.length === 4 && sm[3].text === '見本の策。手すりを付ける' && sm[3].owner === '見本 担当' && sm[3].due === '2026-12-20' && sm[1].doneOn.length === 10, sm);
  t('保存の後に期限の材料を読み直し、控えが変わる（実施した策は期限切れから外れ、見直しの日が足される）', await page.waitForFunction(() => { try { const o = JSON.parse(localStorage.getItem('acc_menu_due')); return o.mDue.indexOf('2026-03-25') < 0 && o.mDue.indexOf('2026-12-20') >= 0 && o.mRev.length === 2; } catch (e) { return false; } }, null, { timeout: 15000 }).then(() => true, () => false),
    await page.evaluate(() => localStorage.getItem('acc_menu_due')));
  t('紙の見本に策の文が出ない', await page.evaluate(() => !/手すりを付ける|ベッドの高さ/.test(document.getElementById('a-paper') ? document.getElementById('a-paper').innerText : document.body.querySelector('.paperbox').innerText)));

  console.log('\n— 2b. 第1報では入力欄を出さない —');
  await page.click('#a-past [data-aid="' + FIRST + '"]').catch(() => {});
  const otherRes = await page.evaluate(() => draft && String(draft.id));
  if (otherRes !== FIRST) {
    await page.click('[data-act="home"]');
    await page.waitForFunction(() => sub === 'home' && dbState === 'ok', null, { timeout: 15000 });
    await page.evaluate((id) => pickResident_('K001', id), FIRST);
    await page.waitForFunction((id) => draft && String(draft.id) === id && !loading, FIRST, { timeout: 15000 });
  }
  t('第1報では策の入力欄の代わりに「最終報告で書きます」の案内', await page.evaluate(() => document.querySelectorAll('#a-meas .ms-i').length === 0 && /最終報告で書きます/.test(document.getElementById('a-meas').textContent) && !document.querySelector('#a-meas [data-act="m-add"]')));

  console.log('\n— 4. 月ごとの集計 —');
  await page.click('[data-act="home"]');
  await page.waitForFunction(() => sub === 'home' && dbState === 'ok' && chainState === 'ok', null, { timeout: 15000 });
  await page.click('[data-act="stats"]');
  await page.evaluate(() => { statsYm = '2026-03'; paintStats_(); });
  const st = await page.evaluate(() => document.getElementById('a-stats-body').innerText);
  t('集計に「再発防止策の実施」の表（期限の来た策3・実施3・期限までに1・実施率100%）', /再発防止策の実施/.test(st) && /策の実施率\s+100%/.test(st) && /期限の来た策\s+3/.test(st) && /うち期限までに実施\s+1/.test(st), st);
  t('集計に「同じ方の同じ種類の再発」の群', /同じ方の同じ種類の再発/.test(st));
  t('集計に策の文・担当・氏名を出さない', !/見本の策|見本 職員|架空 花子|見本 太郎/.test(st));
  await page.screenshot({ path: path.join(OUT, '4-stats.png'), fullPage: true });

  console.log('\n— 5. 画面のエラー —');
  t('画面のエラー 0', errs.length === 0, errs);
  await ctx.close();

  /* 6. 策の効き目（2026-12-18 本人指示）: 見本 太郎の誤薬（3/2）で決めた策（3/9・4/2 に始めた）の後、4/15 にもう一度誤薬 → 前1件・後1件で変わらない＝見直す策2つ */
  console.log('\n— 6. 策の効き目・見直す策 —');
  const EXTRA = { id: 'a0000000-0000-4000-8000-000000000009', tenant_id: 'kakuu-tenant', resident_id: 'K002', resident_name: '見本 太郎', occurred_on: '2026-04-15', report_kind: 'first', report_no: null,
    submit_date: '2026-04-16', prev_id: null, rev: 1, created_at: '2026-04-16T10:00:00+09:00', updated_at: '2026-04-16T10:00:00+09:00', cancelled_at: null,
    data: { name: '見本 太郎', occurDate: '2026-04-15', occurHour: '9', place: ['dining'], kind: ['med'], careLevel: '要支援2' } };
  const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  for (const rt of FX.routesFor({ extra: [EXTRA] })) await ctx2.route(rt.match, rt.handle);
  await ctx2.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, FX.storage);
  const p2 = await ctx2.newPage();
  const errs2 = [];
  p2.on('pageerror', (e) => errs2.push(String(e)));
  await p2.goto(server.url + '/accident-report.html');
  await p2.waitForFunction(() => typeof chainState !== 'undefined' && chainState === 'ok' && typeof dbState !== 'undefined' && dbState === 'ok', null, { timeout: 20000 });
  const due2 = await p2.evaluate(() => document.getElementById('a-due').innerText);
  t('一覧の画面に「見直す策（事故防止委員会の議題の候補）」と、判定の月ごとの見直す策（氏名・策の文・前後の件数）', /見直す策（事故防止委員会の議題の候補）/.test(due2) && /2026年6月に3か月たった策（1件）/.test(due2) && /2026年7月に3か月たった策（1件）/.test(due2)
    && /夜の巡回を1回増やす/.test(due2) && /靴を替える/.test(due2) && /前の3か月 1件 → 始めてから3か月 1件/.test(due2) && /ヒヤリハットは入居者を記録しないため数えていません/.test(due2), due2);
  const md2 = await p2.evaluate(() => localStorage.getItem('acc_menu_due'));
  let mo2 = null; try { mo2 = JSON.parse(md2); } catch (e) { mo2 = null; }
  t('控えの mEff は見直す策の判定の日だけ（氏名・策の文なし）', mo2 && JSON.stringify(mo2.mEff) === '["2026-06-09","2026-07-02"]' && !/見本|架空|K00/.test(md2), md2);
  await p2.screenshot({ path: path.join(OUT, '6-effect-home.png'), fullPage: true });
  await p2.click('[data-act="stats"]');
  await p2.evaluate(() => { statsMode = 'period'; perFrom = '2026-06'; perTo = '2026-08'; paintStats_(); });
  const st2 = await p2.evaluate(() => document.getElementById('a-stats-body').innerText);
  t('期間のまとめに「策の効き目」（減った・変わらない・増えた）と要点の1行', /策の効き目 減った0・変わらない2・増えた0/.test(st2) && /策の効き目/.test(st2) && /変わらない\s+2\s+0\s+\+2/.test(st2), st2);
  t('期間のまとめに氏名・策の文を出さない', !/見本 太郎|夜の巡回|靴を替える/.test(st2));
  t('画面のエラー 0（策の効き目）', errs2.length === 0, errs2);
  await ctx2.close();
} finally {
  await browser.close();
  await server.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
if (fail) process.exitCode = 1;
