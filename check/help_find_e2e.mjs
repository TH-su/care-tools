/* check/help_find_e2e.mjs — 使い方の「困っていることから探す」（help-find.js・2026-12-06 本人指示）の通し試験と撮影
 *   node check/help_find_e2e.mjs
 * 本物の Chromium で help.html を開き（外へは通信しない）、
 *   1. 探す入口が頁の先頭に出る・依頼の4つの言葉で困りごとが見つかる・結果を押すと対処へ移り焦点が当たる（閉じた「くわしい使い方」は開く）
 *   2. 数えるのは印と回数だけ（控え su_help_q に打った文字が入らない・同じ言葉は1回）・見つからなかった言葉は印 - で数える
 *      見つからなかった言葉が決まった語の一覧の語を含む時だけ、語の印を su_help_w に足す（一覧に無い言葉は足さない・2026-12-08）
 *   1b. 言い換え（help-alias.js）を1組入れた頁で、その語を含む言葉が見つかり印 alias で数える（画面の配線）
 *   3. 断りの文から来た時（?t=open&from=resident-master）は来た画面の困りごとへ移り、数えない・?sec= は今までどおり
 *   4. 幅390 で横はみ出し 0・画面のエラー 0
 * を確かめ、check/out/help_find/ に絵を残す。★架空データだけ。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'help_find'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };

async function open(browser, base, q, opt) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }, opt || {}));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + '/help.html' + (q || ''));
  await page.waitForSelector('#hf-box:not([hidden])', { timeout: 15000 });
  return { ctx, page, errs };
}
const store = (page) => page.evaluate(() => localStorage.getItem('su_help_q'));

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1. 探して対処へ移る —');
  {
    const { ctx, page, errs } = await open(browser, server.url);
    const top = await page.evaluate(() => {
      const f = document.getElementById('hf-box').getBoundingClientRect().top, s = document.getElementById('h-start').getBoundingClientRect().top;
      return f < s;
    });
    t('探す入口は「はじめて使う時」より上に出る', top);
    t('札（よくある困りごと）が並ぶ', (await page.locator('#hf-chips .hf-chip').count()) >= 10);
    for (const w of ['保存できない', '印刷が崩れる', 'ログインできない', '送信待ちが消えない']) {
      await page.fill('#hf-q', w);
      await page.press('#hf-q', 'Enter');
      const n = await page.locator('#hf-res li').count();
      t('「' + w + '」で困りごとが見つかる', n >= 1, n);
    }
    await page.screenshot({ path: path.join(OUT, 'pc-results.png'), fullPage: false });
    /* 閉じた「くわしい使い方」の中の困りごとを押す */
    await page.fill('#hf-q', 'HEIC');
    await page.press('#hf-q', 'Enter');
    const first = page.locator('#hf-res a').first();
    const href = await first.getAttribute('href');
    await first.click();
    const st = await page.evaluate((id) => {
      const dt = document.getElementById(id.slice(1));
      const d = dt && dt.closest('details');
      return { focused: document.activeElement === dt, open: d ? d.open : null, lit: dt && dt.classList.contains('hf-lit') };
    }, href);
    t('結果を押すと、閉じた「くわしい使い方」を開いて対処の見出しに焦点が当たる', st.focused && st.open === true && st.lit, st);
    const s1 = await store(page);
    const q1 = JSON.parse(s1 || '{}');
    t('控えは「日|hit|印」の形だけ', Object.keys(q1).length >= 4 && Object.keys(q1).every((k) => /^\d{4}-\d{2}-\d{2}\|(hit\|[a-z][a-z0-9-]*|miss\|-)$/.test(k)), q1);
    t('控えに打った文字が無い', !/保存|印刷|ログイン|送信|HEIC|heic/.test(s1));
    /* 同じ言葉を何度押しても1回 */
    const before = Object.values(q1).reduce((a, b) => a + b, 0);
    await page.press('#hf-q', 'Enter');
    await page.press('#hf-q', 'Enter');
    const after = Object.values(JSON.parse(await store(page))).reduce((a, b) => a + b, 0);
    t('同じ言葉は1回だけ数える', before === after, [before, after]);
    /* A→B→A と戻っても A は1回 */
    await page.fill('#hf-q', '印刷が崩れる'); await page.press('#hf-q', 'Enter');
    const ab = Object.values(JSON.parse(await store(page))).reduce((a, b) => a + b, 0);
    await page.fill('#hf-q', 'HEIC'); await page.press('#hf-q', 'Enter');
    await page.fill('#hf-q', '印刷が崩れる'); await page.press('#hf-q', 'Enter');
    const aba = Object.values(JSON.parse(await store(page))).reduce((a, b) => a + b, 0);
    t('前に探した言葉へ戻っても数えない（A→B→A）', ab === aba, [ab, aba]);
    /* 見つからない言葉（架空の氏名） */
    await page.fill('#hf-q', '見本甲乙');
    await page.press('#hf-q', 'Enter');
    const s2 = await store(page);
    t('見つからない言葉は印 - で1回数え、打った文字は残さない', /\|miss\|-"/.test(s2) && s2.indexOf('見本') < 0, s2);
    t('見つからない時は案内の文を出す', /見つかりませんでした/.test(await page.textContent('#hf-st')));
    t('住所に打った言葉を載せない', page.url().indexOf('%E8%A6%8B') < 0 && page.url().indexOf('見本') < 0, page.url());
    t('一覧に無い言葉では語の控え（su_help_w）を作らない', (await page.evaluate(() => localStorage.getItem('su_help_w'))) === null);
    {
      /* 今の help.html で見つからない、一覧の語（2026-12-08 本人の決定 1） */
      const req = createRequire(import.meta.url);
      const C = req(path.join(ROOT, 'help-find-calc.js')), V = req(path.join(ROOT, 'help-vocab.js')), AL = req(path.join(ROOT, 'help-alias.js'));
      const H = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8'), strip = (x) => x.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(), raw = [];
      for (const m of H.matchAll(/<section class="cd(?: hs)?" id="sec-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/section>/g)) {
        for (const p of m[2].matchAll(/<dt(?: id="[a-z0-9-]+")?>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) raw.push({ sec: m[1], screen: '', title: strip(p[1]), text: strip(p[2]) });
      }
      const IDX = C.prep(raw);
      const w = (V.find((p) => p[0].length >= 3 && !C.search(IDX, p[0], '', AL).list.length) || [])[0];
      t('ためす材料: 今見つからない一覧の語がある', !!w);
      if (w) {
        await page.fill('#hf-q', w);
        await page.press('#hf-q', 'Enter');
        const sw = await page.evaluate(() => localStorage.getItem('su_help_w')) || '';
        t('一覧の語で見つからなかった時は、語の印（v-…）だけを su_help_w に足し、打った文字は残さない',
          sw.indexOf('|' + C.vocabId(w) + '"') > 0 && sw.indexOf(w) < 0 && /\|miss\|-":2/.test(await store(page)), [sw, await store(page)]);
      }
    }
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 1b. 言い換えを足した頁で「見つかった」に入る（画面の配線・2026-12-08）—');
  {
    /* 今見つからない一覧の語（節が1つ）を、言い換えを1組だけ入れた help-alias.js で配り、画面で探す */
    const req = createRequire(import.meta.url);
    const C = req(path.join(ROOT, 'help-find-calc.js')), V = req(path.join(ROOT, 'help-vocab.js')), AL = req(path.join(ROOT, 'help-alias.js'));
    const H = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8'), strip = (x) => x.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(), raw = [];
    for (const m of H.matchAll(/<section class="cd(?: hs)?" id="sec-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/section>/g)) {
      for (const p of m[2].matchAll(/<dt(?: id="[a-z0-9-]+")?>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) raw.push({ sec: m[1], screen: '', title: strip(p[1]), text: strip(p[2]) });
    }
    const IDX = C.prep(raw), SECS = new Set(IDX.map((e) => e.sec));
    const p = V.find((x) => x[0].length >= 3 && x[1] && x[1].split(' ').length === 1 && SECS.has(x[1]) && !C.search(IDX, x[0], '', AL).list.length);
    t('ためす材料: 今見つからない、節が1つの一覧の語がある', !!p);
    if (p) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
      await ctx.route('**/help-alias.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8',
        body: '(function(root){var A=' + JSON.stringify(AL.concat([[p[0], p[1]]])) + ';if(typeof module!=="undefined"&&module.exports)module.exports=A;else if(root&&!root.HelpAlias)root.HelpAlias=A;})(typeof window!=="undefined"?window:this);' }));
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(server.url + '/help.html');
      await page.waitForSelector('#hf-box:not([hidden])', { timeout: 15000 });
      await page.fill('#hf-q', p[0] + 'が分からない');
      await page.press('#hf-q', 'Enter');
      const hrefs = await page.locator('#hf-res a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
      const q = await store(page) || '';
      t('言い換えの語を含む言葉で、その節の困りごとが見つかり、印 alias で数える（語の控えは作らない）',
        hrefs.length >= 1 && /\|hit\|alias"/.test(q) && (await page.evaluate(() => localStorage.getItem('su_help_w'))) === null, { n: hrefs.length, q });
      t('画面のエラー 0', errs.length === 0, errs);
      await ctx.close();
    }
  }

  console.log('\n— 2. 断りの文から来た時 —');
  {
    const { ctx, page, errs } = await open(browser, server.url, '?t=open&from=resident-master');
    await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'DT', null, { timeout: 5000 }).catch(() => {});
    const st = await page.evaluate(() => {
      const a = document.activeElement;
      return { tag: a && a.tagName, sec: a && a.closest('section') && a.closest('section').id, text: a && a.textContent, q: document.getElementById('hf-q').value };
    });
    t('来た画面（入居者マスタ）の「開けない」困りごとへ移る', st.tag === 'DT' && st.sec === 'sec-resident-master' && /開けません/.test(st.text), st);
    t('探す欄に札の言葉が入る', st.q === '画面が開けない', st.q);
    t('断りの文から来た時は数えない', (await store(page)) === null);
    await page.screenshot({ path: path.join(OUT, 'pc-from-gate.png') });
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, server.url, '?t=offline&from=kintai');
    await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'DT', null, { timeout: 5000 }).catch(() => {});
    const sec = await page.evaluate(() => { const a = document.activeElement; return a && a.closest('section') && a.closest('section').id; });
    t('来た画面に合う困りごとが無い時は「どの画面でも出る断り」へ移る（勤怠管理・つながらない）', sec === 'sec-kintai' || sec === 'sec-common', sec);
    await ctx.close();
  }
  {
    /* ログインしていない端末の帯から来た時 */
    const { ctx, page } = await open(browser, server.url, '?t=login&why=loginband&from=facesheet');
    await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'DT', null, { timeout: 5000 }).catch(() => {});
    const st = await page.evaluate(() => { const a = document.activeElement; return { id: a && a.id, sec: a && a.closest('section') && a.closest('section').id }; });
    t('ログインしていない端末の帯から来た時は、共通の節の帯の見出しへ移る（フェイスシートから）', st.id === 'f-common-loginband' && st.sec === 'sec-common', st);
    t('帯から来た時も数えない', (await store(page)) === null);
    await ctx.close();
  }
  for (const [why, want] of [['denied', '止められています'], ['signedout', 'ログインしてください'], ['error', '確かめられませんでした'], ['unknown', '決まりを読めませんでした'], ['mfa', '2段階認証']]) {
    const { ctx, page } = await open(browser, server.url, '?t=open&why=' + why + '&from=kintai-clock');
    await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'DT', null, { timeout: 5000 }).catch(() => {});
    const st = await page.evaluate(() => { const a = document.activeElement; return { sec: a && a.closest('section') && a.closest('section').id, text: a && a.textContent }; });
    t('覆いの理由 ' + why + ' から来た時は、共通の節のその理由の見出しへ移る（出勤・退勤の打刻から）', st.sec === 'sec-common' && st.text.indexOf(want) >= 0, st);
    t('理由 ' + why + ' から来た時も数えない', (await store(page)) === null);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, server.url, '?t=nope&from=<x>');
    t('決まっていない印では何もしない（探す欄は空・数えない）', (await page.inputValue('#hf-q')) === '' && (await store(page)) === null);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, server.url, '?sec=care-schedule');
    await page.waitForTimeout(300);
    t('?sec= は今までどおり画面の節へ移る', await page.evaluate(() => document.activeElement && document.activeElement.id === 'h-care-schedule'));
    await ctx.close();
  }

  console.log('\n— 3. iPhone の幅 —');
  {
    const { ctx, page, errs } = await open(browser, server.url, '', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.fill('#hf-q', '保存できない');
    await page.press('#hf-q', 'Enter');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    t('幅390 で横はみ出し 0', over <= 0, over);
    const small = await page.$$eval('#hf-box button, #hf-box input, #hf-res a', (els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
    t('押す所と入力欄は高さ 44px 以上', small === 0, small);
    t('入力の文字は 16px 以上', await page.$eval('#hf-q', (e) => parseFloat(getComputedStyle(e).fontSize) >= 16));
    await page.screenshot({ path: path.join(OUT, 'iphone-results.png') });
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log('\n結果: 成功 ' + pass + ' / 失敗 ' + fail);
process.exit(fail ? 1 : 0);
