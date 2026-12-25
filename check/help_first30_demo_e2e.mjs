/* check/help_first30_demo_e2e.mjs — 「最初の30分」を通してもらう日の流れを、架空の2人で頭から終わりまで通す試験（2026-12-19 本人指示）
 *   node check/help_first30_demo_e2e.mjs
 * 本物の Chromium で help.html を開き（外へは通信しない・時計は試験が進める）、
 *   1. 架空の1人目（介護職・スマートフォン）が ?start=care から1〜5を通し、2番・3番で「ここで分からなかった」を押し、25分で最後まで見る
 *      → 端末の控え su_help_q の増えた分から、写しの見比べと同じ dayLines で結果の1行を作る
 *   2. 書き直しの道具（check/help-rewrite.mjs）でその1行を一覧へ足し、押された手順の下書きを作り、架空の言い換えを書いて確かめ、頁へ入れる
 *   3. 架空の2人目が「書き直した頁」で通す（3番だけで押し、15分）→ 結果の1行を一覧へ足す
 *   4. 運用の節の「1人目と2人目の比べ」の表に、分からなかった回数が減ったこと・時間が短くなったことが出る・名前や時刻が入らない
 *   5. 幅390 と 1280 で頁の横はみ出し 0・画面のエラー 0
 * を確かめる。本物の help.html のファイルは書き換えない（書き直した頁は試験の中で差し替えて配るだけ）。
 * 結果の頁と絵は check/out/help_first30_demo/ に残す。★架空データだけ。共通 DB へは送らない（メニューを開かない）。
 */
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
import * as RW from './help-rewrite.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'help_first30_demo'));
const HS = (() => { const box = {}; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'help-start.js'), 'utf8'), box); return box.HelpStart; })();
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };

const YM = '2026-12';
const PHONE = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const ORIG = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8');

/* 控え su_help_q（{"日|hit|印": 回数}）→ 回数の行（help_counts_get の rows と同じ形） */
const rowsOf = (raw) => Object.keys(raw || {}).map((k) => { const p = k.split('|'); return { kind: p[1], topic: p.slice(2).join('|'), n: raw[k] }; });

/* 1人に通してもらう。stuckAt: 「ここで分からなかった」を押す手順・minutes: 1を開いてから最後まで見るまでの分 */
async function walk(browser, base, html, stuckAt, minutes, shot) {
  const ctx = await browser.newContext(Object.assign({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }, PHONE));
  await ctx.route('**/help.html*', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.clock.install({ time: new Date('2026-12-21T09:00:00+09:00') });
  await page.goto(base + '/help.html?start=care');
  await page.waitForSelector('#fs-q-care:not([hidden])', { timeout: 15000 });
  const before = rowsOf(await page.evaluate(() => JSON.parse(localStorage.getItem('su_help_q') || '{}')));
  for (let s = 1; s <= 5; s++) {
    if (stuckAt.includes(s)) {
      await page.click('#fs-q-care');
      await page.waitForFunction(() => document.getElementById('fs-qm-care').textContent.indexOf('受け取りました') >= 0);
    }
    if (s === 4) await page.clock.fastForward(minutes * 60000);
    if (s < 5) await page.click('#fs-next-care');
  }
  await page.waitForSelector('#fs-end-care:not([hidden])');
  if (shot) await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
  const after = rowsOf(await page.evaluate(() => JSON.parse(localStorage.getItem('su_help_q') || '{}')));
  await ctx.close();
  return { lines: HS.dayLines(before, after, YM), errs, after };
}

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1. 架空の1人目が通す —');
  const p1 = await walk(browser, server.url, ORIG, [2, 3], 25, 'person1-end.png');
  const line1 = (p1.lines || [])[0];
  t('結果の1行が1つ出る（介護職・最後まで見た・20〜30分・2番と3番）', p1.lines && p1.lines.length === 1 &&
    line1 === YM + '｜介護職｜最後まで：見た｜時間：20〜30分｜分からなかった：2番・スマートフォン 1回、3番・スマートフォン 1回', p1.lines);
  t('控えに入るのは日・印・回数だけ（名前・時刻の欄が無い）', p1.after.every((x) => /^s30(q|m)?-/.test(x.topic) && x.kind === 'hit'), p1.after);
  t('画面のエラー 0（1人目）', p1.errs.length === 0, p1.errs);

  console.log('\n— 2. 一覧へ足し、書き直しの下書きを作って頁へ入れる —');
  let html = RW.logLine(ORIG, line1);
  html = RW.renderCmp(html);
  t('一覧に1行が入り「まだありません」が消える', RW.logLinesOf(html).length === 1 && RW.logLinesOf(html)[0] === line1);
  t('比べる表は1人だけの間は「まだありません」', /id="ops-cmp"[^>]*>\s*<p class="muted">まだありません/.test(html));
  const parsed = HS.parseDayLine(line1);
  const d = RW.draftOf(parsed.rows, parsed.ym, RW.stepsOf(html), true);
  t('下書きは押された2つの手順（care-2・care-3）', d && d.keys.join(',') === 'care-2,care-3', d && d.keys);
  /* 架空の言い換え（今の文より短く・今の文にあるボタンの名前だけ） */
  const REW = {
    'care-2': 'メニューの ［出勤・退勤の打刻］ で ［出勤］ か ［退勤］ を押し、名前とパスコードを入れて ［決定］ を押します。',
    'care-3': 'メニューの ［ワークスケジュール］ で、職員ごとの1日の支援を見ます。日は ［◀］ ［▶］ で移ります。'
  };
  let md = d.md;
  RW.parseDraft(md).forEach((it) => {
    md = md.replace(new RegExp('(<!-- step:' + it.key + ' -->[\\s\\S]*?\\| 短く言い換えた文 \\| )' + RW.TODO), '$1' + REW[it.key]);
    md = md.replace(new RegExp('(<!-- step:' + it.key + ' -->[\\s\\S]*?\\| 画面の絵の差し替え案 \\| )' + RW.TODO), '$1押すボタンに丸を付けた絵にする（架空のデータで撮り直す）');
  });
  const c = RW.checkDraft(md, RW.stepsOf(html), d.md);
  t('下書きの確かめが通る', c.ok, c.errors);
  fs.writeFileSync(path.join(OUT, 'draft.md'), md);
  const html2 = RW.applyDraft(html, md, d.md);
  const st2 = RW.stepsOf(html2);
  t('頁の2番・3番の説明が言い換えに替わる（見出し・絵は同じ）', st2['care-2'].plain === REW['care-2'] && st2['care-3'].plain === REW['care-3'] &&
    st2['care-2'].img === RW.stepsOf(ORIG)['care-2'].img && st2['care-1'].plain === RW.stepsOf(ORIG)['care-1'].plain);

  console.log('\n— 3. 架空の2人目が書き直した頁で通す —');
  const p2 = await walk(browser, server.url, html2, [3], 15, 'person2-end.png');
  const line2 = (p2.lines || [])[0];
  t('2人目の1行（10〜20分・3番だけ）', line2 === YM + '｜介護職｜最後まで：見た｜時間：10〜20分｜分からなかった：3番・スマートフォン 1回', p2.lines);
  t('画面のエラー 0（2人目）', p2.errs.length === 0, p2.errs);
  let html3 = RW.renderCmp(RW.logLine(html2, line2));

  console.log('\n— 4. 比べる表 —');
  const box = html3.slice(html3.indexOf('<div id="ops-cmp"'), html3.indexOf('<!-- /ops-cmp -->'));
  t('表に介護職の1人目・2人目の2行', (box.match(/<tr><th scope="row">介護職・[12]人目/g) || []).length === 2, box);
  t('増減: 分からなかった 2回→1回（1回減った）・時間 20〜30分→10〜20分（短くなった）', box.indexOf('分からなかった 2回→1回（1回減った）・時間 20〜30分→10〜20分（短くなった）') >= 0, box);
  t('表に日・時刻の形が入らない（9時・09:00・21日 など）', !/\d{1,2}:\d{2}|\d{1,2}時|\d{1,2}日/.test(box), box);
  /* 1行に2人分が入った行は比べない */
  const multi = RW.cmpHtml([line1, YM + '｜介護職｜最後まで：見た（2人）｜時間：10〜20分 2人｜分からなかった：0件', line2]);
  t('2人分の1行は比べず、断りに数だけ出す', (multi.match(/<tr>/g) || []).length === 3 && multi.indexOf('2人分以上が1行に入った 1行') >= 0, multi);
  t('同じ役割が1行だけなら「まだありません」', /まだありません/.test(RW.cmpHtml([line1, YM + '｜看護職｜最後まで：見た｜時間：10分未満｜分からなかった：0件'])));
  fs.writeFileSync(path.join(OUT, 'help-demo.html'), html3);

  console.log('\n— 5. 見た目（運用の節） —');
  for (const vp of [{ w: 390, h: 844, n: 'ops-390.png', o: PHONE }, { w: 1280, h: 900, n: 'ops-1280.png', o: { viewport: { width: 1280, height: 900 } } }]) {
    const ctx = await browser.newContext(Object.assign({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }, vp.o));
    await ctx.route('**/help.html*', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html3 }));
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(server.url + '/help.html#h-ops-cmp');
    await page.waitForSelector('#ops-cmp table');
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    t('幅' + vp.w + ': 頁の横はみ出し 0（表は箱の中で横に送る）・画面のエラー 0', ov <= 0 && errs.length === 0, { ov, errs });
    await page.locator('#ops-box').screenshot({ path: path.join(OUT, vp.n) });
    await ctx.close();
  }
  t('本物の help.html は書き換えていない', fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8') === ORIG);
} finally {
  await browser.close();
  await server.close();
}
console.log('\n合格 ' + pass + ' / 不合格 ' + fail + '（絵と結果の頁: check/out/help_first30_demo/）');
process.exitCode = fail ? 1 : 0;
