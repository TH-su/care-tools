/* check/accident_hiyari_e2e.mjs — 事故報告書の画面のヒヤリハット（2026-12-08 本人指示）の通し試験
 *   node check/accident_hiyari_e2e.mjs
 * 本物の Chromium で accident-report.html を開き（通信は check/fixtures/accident-report.mjs の架空の応答だけ・外へは出ない）、
 *   1. 現場の端末・現場のアカウント: ヒヤリを書く画面だけが出て、事故報告書の画面は隠れたまま。事故報告書の表・関数・入居者の名簿を1回も読みに行かない。
 *      一覧は自分が書いたヒヤリだけ（hy_list を p_all=false で呼ぶ・書いた人の名前は出さない）
 *   2. 書いて送る: 選んだ場所・種類・文が hy_add の本文に入り（氏名・番号の鍵は無い）、送った後は白紙に戻り、自分の一覧に増える。
 *      書きかけの間は「保存していない」扱い（読み込み直しの前に確かめる）。足りない時は送らずに断る
 *   3. 自分の確かめ待ちのヒヤリは取り消せる（確かめの窓のあと hy_cancel）
 *   4. 事務所PC: 一覧の画面に「ヒヤリハット（確かめ待ち）」が出て、全員の確かめ待ちを並べ「確かめた」で hy_check を送る
 *   5. 月ごとの集計に「事故とヒヤリの比」「場所と時間帯の重なり」が出る（ヒヤリの文・書いた人・氏名は出さない）
 *   6. 事務所PCでも ?view=hiyari ならヒヤリを書く画面だけ（事故報告書は読まない）
 *   2b. 送る時に通信が切れても届いていれば送れたとみなす・2c. 書きかけで見出しのリンクを押すと確かめる
 *   7. 事務所の用途の端末で現場のアカウントが事故報告書を開くと、ヒヤリを書く画面へ回す
 *   画面のエラー 0
 * ★架空データだけ。check/out/accident_hiyari/ に絵を残す。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
import * as FX from './fixtures/accident-report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'accident_hiyari'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
/* 事故報告書・入居者の名簿・期限の材料に当たる要求（現場の画面では1つも出してはいけない） */
const ACCISH = (x) => x.name === 'DENIED' || x.name === 'acc_reports' || /^acc_/.test(x.name) || /^res_/.test(x.name);

async function open(browser, server, { role, device, url, log, at, rules, fieldAccDenied }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  for (const rt of FX.routesFor({ log, role, rules, fieldAccDenied })) await ctx.route(rt.match, rt.handle);
  const st = Object.assign({}, FX.storage, { su_device_role: device });
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, st);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  if (at) await page.clock.setFixedTime(new Date(at));   // 集計の材料（2026年3月）が直近12か月の読み込みに入る日に止める
  await page.goto(server.url + '/' + url);
  return { ctx, page, errs };
}
const okDialog = async (page) => { const b = page.locator('.sud-dlg .sud-btn.pri:visible'); await b.waitFor({ timeout: 10000 }); await page.waitForTimeout(400); /* 開いてすぐの押し間違いの守り（su-dialog の 350ms）より後に押す */ await b.click(); };

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1. 現場の端末・現場のアカウント —');
  {
    const log = [];
    /* 2026-12-18 から現場の端末でも事故報告書を開くので、ヒヤリはメニューの「ヒヤリハット」の入口（?view=hiyari）から開く */
    const { ctx, page, errs } = await open(browser, server, { role: 'field', device: 'field', url: 'accident-report.html?view=hiyari', log, fieldAccDenied: true });
    await page.waitForFunction(() => typeof view !== 'undefined' && view === 'hy' && document.querySelectorAll('#a-hy-mine .hy-item').length >= 1, null, { timeout: 20000 });
    const s1 = await page.evaluate(() => ({ title: document.title, h1: document.querySelector('.hdr h1').textContent, app: document.getElementById('a-app').hidden, hy: document.getElementById('a-hy').hidden,
      mine: document.getElementById('a-hy-mine').innerText, items: document.querySelectorAll('#a-hy-mine .hy-item').length, office: document.getElementById('a-hy-office').innerHTML }));
    t('ヒヤリを書く画面だけが出る（見出し「ヒヤリハット」・事故報告書の画面は隠れたまま）', s1.title === 'ヒヤリハット' && s1.h1 === 'ヒヤリハット' && s1.app === true && s1.hy === false, s1);
    t('自分が書いたヒヤリだけ（架空の1件）・書いた人の名前は出さない', s1.items === 1 && /立ち上がる時にふらついた/.test(s1.mine) && !/むせ込み|つまずき|見本の書き手/.test(s1.mine), s1.mine);
    const lists = log.filter((x) => x.name === 'hy_list');
    t('一覧は hy_list を p_all=false で呼ぶ', lists.length >= 1 && lists.every((x) => x.body.p_all === false), lists);
    t('事故報告書の表・関数・入居者の名簿を1回も読みに行かない', log.filter(ACCISH).length === 0, log.filter(ACCISH).map((x) => x.name));
    await page.screenshot({ path: path.join(OUT, '1-field.png'), fullPage: true });

    console.log('\n— 2. 書いて送る —');
    log.length = 0;
    await page.click('#a-hy-send');
    const m0 = await page.evaluate(() => document.getElementById('a-hy-msg').textContent);
    t('足りない時は送らずに断る（場所・種類・どうなりそうだったか）', /場所/.test(m0) && /種類/.test(m0) && /どうなりそうだったか/.test(m0) && log.filter((x) => x.name === 'hy_add').length === 0, m0);
    await page.click('#a-hy-form [data-hy-g="place"][data-id="hall"]');
    await page.click('#a-hy-form [data-hy-g="kind"][data-id="fall"]');
    await page.selectOption('#a-hy-h', '10');
    await page.fill('#a-hy-what', '見本の文。手すりから手が離れて <転びそう> になった');
    await page.fill('#a-hy-act', '見本の文。そばについて歩いた');
    t('押した選択肢は押された印（aria-pressed）になる', await page.evaluate(() => document.querySelector('[data-hy-g="place"][data-id="hall"]').getAttribute('aria-pressed') === 'true'));
    t('書きかけの間は保存していない扱い', await page.evaluate(() => window.AccHy.dirty() === true));
    await page.click('#a-hy-send');
    await page.waitForFunction(() => document.querySelectorAll('#a-hy-mine .hy-item').length === 2, null, { timeout: 15000 });
    const add = log.filter((x) => x.name === 'hy_add').pop();
    const pb = add && add.body && add.body.p;
    t('hy_add の本文: 場所・種類・時刻・文（< > は全角）・送る印だけ（氏名・番号の鍵は無い）', pb && JSON.stringify(pb.place) === '["hall"]' && JSON.stringify(pb.kind) === '["fall"]' && pb.h === 10
      && pb.what === '見本の文。手すりから手が離れて ＜転びそう＞ になった' && pb.act === '見本の文。そばについて歩いた' && /^hy-[0-9a-f]{16}$/.test(pb.k)
      && Object.keys(pb).sort().join() === 'act,d,h,k,kind,place,what', pb);
    t('送った後は白紙に戻り、保存していない扱いでなくなる', await page.evaluate(() => document.getElementById('a-hy-what').value === '' && window.AccHy.dirty() === false
      && document.querySelector('[data-hy-g="place"][data-id="hall"]').getAttribute('aria-pressed') === 'false'));

    console.log('\n— 3. 自分の確かめ待ちを取り消す —');
    log.length = 0;
    const btn = await page.$('#a-hy-mine [data-hy-act="cancel"]');
    t('自分の確かめ待ちには「取り消す」・確かめ済みには出さない', !!btn && (await page.$$('#a-hy-mine [data-hy-act="cancel"]')).length === 1 && (await page.$$('#a-hy-mine [data-hy-act="check"]')).length === 0);
    await btn.click();
    await okDialog(page);
    await page.waitForFunction(() => document.querySelectorAll('#a-hy-mine .hy-item').length === 1, null, { timeout: 15000 });
    t('確かめの窓のあと hy_cancel を送り、一覧から消える', log.some((x) => x.name === 'hy_cancel'));
    t('ここまでも事故報告書の表・関数・名簿は読まない', log.filter(ACCISH).length === 0, log.filter(ACCISH).map((x) => x.name));

    console.log('\n— 2b. 通信が切れても届いていた時は送れたとみなす（同じ印・二重に書かせない） —');
    {
      let lastK = '';
      await page.route(FX.URL + '/rest/v1/rpc/hy_add', (r) => { try { lastK = JSON.parse(r.request().postData()).p.k; } catch (e) { lastK = ''; } return r.abort(); });
      await page.route(FX.URL + '/rest/v1/rpc/hy_list', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, v: 1, can_check: false, all: false,
        rows: [{ id: 'h0000000-0000-4000-8000-0000000000b2', k: lastK, d: '2026-03-04', h: 9, place: ['bath'], kind: ['fall'], what: '見本の文。届いていた分', act: null, status: 'open', rev: 1, mine: true, who: null }] }) }));
      await page.click('#a-hy-form [data-hy-g="place"][data-id="bath"]');
      await page.click('#a-hy-form [data-hy-g="kind"][data-id="fall"]');
      await page.fill('#a-hy-what', '見本の文。届いていた分');
      await page.click('#a-hy-send');
      await page.waitForFunction(() => /届いていた分/.test(document.getElementById('a-hy-mine').innerText), null, { timeout: 15000 });
      t('送る時に通信が切れても、自分の一覧に同じ印があれば送れたとして白紙に戻す（断りを出さない）', !!lastK && await page.evaluate(() => document.getElementById('a-hy-what').value === '' && window.AccHy.dirty() === false
        && document.getElementById('a-hy-msg').textContent === ''), lastK);
      await page.unroute(FX.URL + '/rest/v1/rpc/hy_list'); await page.unroute(FX.URL + '/rest/v1/rpc/hy_add');

      /* 届いたか分からないまま断った後に文を直して送ると、先に一覧を読み、先の分が届いていれば新しい印で送らずに知らせる（2件にしない） */
      let k1 = '', adds = 0, seen = false;
      await page.route(FX.URL + '/rest/v1/rpc/hy_add', (r) => { adds++; try { k1 = k1 || JSON.parse(r.request().postData()).p.k; } catch (e) { /* 形が違えば印なし */ } return r.abort(); });
      await page.route(FX.URL + '/rest/v1/rpc/hy_list', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, v: 1, can_check: false, all: false,
        rows: seen ? [{ id: 'h0000000-0000-4000-8000-0000000000b3', k: k1, d: '2026-03-04', h: 9, place: ['bath'], kind: ['fall'], what: '見本の文。遅れて届いた分', act: null, status: 'open', rev: 1, mine: true, who: null }] : [] }) }));
      await page.click('#a-hy-form [data-hy-g="place"][data-id="bath"]');
      await page.click('#a-hy-form [data-hy-g="kind"][data-id="fall"]');
      await page.fill('#a-hy-what', '見本の文。遅れて届いた分');
      await page.click('#a-hy-send');
      await page.waitForFunction(() => /書いた文は消えていません/.test(document.getElementById('a-hy-msg').textContent), null, { timeout: 15000 });
      t('届いたか分からない時は断り、書いた文を残す', await page.evaluate(() => document.getElementById('a-hy-what').value === '見本の文。遅れて届いた分'));
      seen = true; const before = adds;
      await page.fill('#a-hy-what', '見本の文。遅れて届いた分（直した）');
      await page.click('#a-hy-send');
      await page.waitForFunction(() => /先に送った分は届いていました/.test(document.getElementById('a-hy-msg').textContent), null, { timeout: 15000 });
      t('直して送り直す前に一覧を読み、先の分が届いていれば新しい印で送らない（2件にしない）', adds === before && await page.evaluate(() => document.getElementById('a-hy-what').value === '見本の文。遅れて届いた分（直した）'), { adds, before });
      await page.unroute(FX.URL + '/rest/v1/rpc/hy_list'); await page.unroute(FX.URL + '/rest/v1/rpc/hy_add');
    }

    console.log('\n— 2c. 書きかけで「← メニュー」を押すと確かめる —');
    {
      await page.fill('#a-hy-what', '見本の文。書きかけ');
      await page.click('header a.hdr-btn[href="index.html"]');
      const dlg = page.locator('.sud-dlg:visible');
      await dlg.waitFor({ timeout: 10000 });
      t('書きかけの間は見出しのリンクで移る前に確かめの窓を出す（移らない）', /送っていないヒヤリがあります/.test(await dlg.innerText()) && /accident-report\.html/.test(page.url()));
      const cancel = page.locator('.sud-dlg .sud-btn:not(.pri):visible').first();
      await page.waitForTimeout(400); await cancel.click();
      await page.waitForTimeout(300);
      t('「キャンセル」で書きかけはそのまま残る', await page.evaluate(() => document.getElementById('a-hy-what').value === '見本の文。書きかけ' && window.AccHy.dirty() === true) && /accident-report\.html/.test(page.url()));
      await page.fill('#a-hy-what', '');
      await page.evaluate(() => { document.getElementById('a-hy-what').dispatchEvent(new Event('input', { bubbles: true })); });
    }

    t('画面のエラー 0（現場）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 4. 事務所PCの確かめの欄 —');
  {
    const log = [];
    const { ctx, page, errs } = await open(browser, server, { role: 'office', device: 'office', url: 'accident-report.html', log });
    await page.waitForFunction(() => typeof chainState !== 'undefined' && chainState === 'ok' && dbState === 'ok' && document.querySelectorAll('#a-hy-office > .hy-list .hy-item').length >= 1, null, { timeout: 20000 });
    const o = await page.evaluate(() => { const b = document.getElementById('a-hy-office'), l = b.querySelector(':scope > .hy-list'); return { txt: l.innerText + b.querySelector(':scope > .sub').innerText, n: l.querySelectorAll('.hy-item').length,
      done: b.querySelector('details.hy-done') ? { sum: b.querySelector('details.hy-done > summary').innerText, n: b.querySelectorAll('details.hy-done .hy-item').length, cancel: b.querySelectorAll('details.hy-done [data-hy-act="cancel"]').length, check: b.querySelectorAll('details.hy-done [data-hy-act="check"]').length } : null }; });
    t('全員の確かめ待ちだけを並べる（架空の1件・書いた人を出す）', o.n === 1 && /つまずき/.test(o.txt) && /書いた人 見本の書き手二/.test(o.txt) && /確かめ待ち 1件/.test(o.txt), o);
    t('確かめた分（この62日）を畳んで並べ、「取り消す」だけを出す（間違えて確かめた分を引っ込められる）', o.done && /確かめた分（この62日・1件）/.test(o.done.sum) && o.done.n === 1 && o.done.cancel === 1 && o.done.check === 0, o.done);
    t('一覧は hy_list を p_all=true で呼ぶ', log.some((x) => x.name === 'hy_list' && x.body.p_all === true));
    await page.screenshot({ path: path.join(OUT, '4-office.png'), fullPage: true });
    log.length = 0;
    await page.click('#a-hy-office [data-hy-act="check"]');
    await page.waitForFunction(() => /確かめ待ちのヒヤリはありません/.test(document.getElementById('a-hy-office').innerText), null, { timeout: 15000 });
    const ck = log.filter((x) => x.name === 'hy_check').pop();
    t('「確かめた」で hy_check を版つきで送る', ck && ck.body.p_id === 'h0000000-0000-4000-8000-000000000004' && ck.body.p_rev === 1, ck);

    console.log('\n— 5. 月ごとの集計 —');
    await page.click('[data-act="stats"]');
    await page.evaluate(() => { statsYm = '2026-03'; paintStats_(); });
    const st = await page.evaluate(() => document.getElementById('a-stats-body').innerText);
    t('「事故とヒヤリの比」（事故1・確かめたヒヤリ4・1：4）', /事故とヒヤリの比/.test(st) && /ヒヤリの件数（確かめた分）\s+4/.test(st) && /1：4/.test(st), st.slice(st.indexOf('ヒヤリハット')));
    t('読んでいない月がある時は、重なりの表を出さずに断り、読んでいない列は「—」（今日の日付では 2026年3月の直近12か月は読み込みの外）',
      /ヒヤリを読んでいない月があるため/.test(st) && !/場所と時間帯の重なり（直近12か月/.test(st), st.slice(st.indexOf('ヒヤリハット')));
    t('集計にヒヤリの文・書いた人・氏名を出さない', !/ふらついた|むせ込み|見本の書き手|架空 花子|見本 太郎/.test(st));
    await page.screenshot({ path: path.join(OUT, '5-stats.png'), fullPage: true });
    t('画面のエラー 0（事務所）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 5b. 月ごとの集計（今日を 2026年4月10日に止めて、2026年3月の直近12か月を全部読んだ時） —');
  {
    const log = [];
    const { ctx, page, errs } = await open(browser, server, { role: 'office', device: 'office', url: 'accident-report.html', log, at: '2026-04-10T10:00:00+09:00' });
    await page.waitForFunction(() => typeof chainState !== 'undefined' && chainState === 'ok' && window.AccHy.officeData().state === 'ok', null, { timeout: 20000 });
    await page.click('#a-hy-office [data-hy-act="check"]');
    await page.waitForFunction(() => /確かめ待ちのヒヤリはありません/.test(document.getElementById('a-hy-office').innerText), null, { timeout: 15000 });
    await page.click('[data-act="stats"]');
    await page.evaluate(() => { statsYm = '2026-03'; paintStats_(); });
    const st = await page.evaluate(() => document.getElementById('a-stats-body').innerText);
    t('読み込みの始まりは 2025年4月1日（直近12か月を全部読んだ）', await page.evaluate(() => window.AccHy.officeData().from === '2025-04-01'));
    t('「事故とヒヤリの比」（事故1・確かめたヒヤリ4・1：4）', /ヒヤリの件数（確かめた分）\s+4/.test(st) && /1：4/.test(st), st.slice(st.indexOf('ヒヤリハット')));
    t('「場所と時間帯の重なり」に食堂の12〜14時台の★・読んでいない月の断りは出さない', /場所と時間帯の重なり/.test(st) && /食堂等共用部・12〜14時台（事故1・ヒヤリ2）/.test(st)
      && !/読んでいない/.test(st), st.slice(st.indexOf('重なる所')));
    t('集計にヒヤリの文・書いた人・氏名を出さない（全部読んだ時）', !/ふらついた|むせ込み|見本の書き手|架空 花子|見本 太郎/.test(st));
    await page.screenshot({ path: path.join(OUT, '5b-stats.png'), fullPage: true });
    t('画面のエラー 0（日付を止めた事務所）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 6. 事務所PCの ?view=hiyari —');
  {
    const log = [];
    const { ctx, page, errs } = await open(browser, server, { role: 'office', device: 'office', url: 'accident-report.html?view=hiyari', log });
    await page.waitForFunction(() => typeof view !== 'undefined' && view === 'hy' && document.querySelectorAll('#a-hy-mine .hy-item').length >= 1, null, { timeout: 20000 });
    t('事務所PCでも ?view=hiyari はヒヤリを書く画面だけ（事故報告書は隠れたまま・読まない）', await page.evaluate(() => document.getElementById('a-app').hidden && !document.getElementById('a-hy').hidden)
      && log.filter(ACCISH).length === 0, log.filter(ACCISH).map((x) => x.name));
    t('書く画面の一覧は自分の分だけ（p_all=false）', log.filter((x) => x.name === 'hy_list').every((x) => x.body.p_all === false));
    t('画面のエラー 0（?view=hiyari）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 7. 管理者が「アプリの使える人」で現場を外した時に、現場のアカウントが事故報告書を開いた時（ログインから戻った時など） —');
  {
    const log = [];
    const { ctx, page, errs } = await open(browser, server, { role: 'field', device: 'office', url: 'accident-report.html', log, rules: { 'accident-report': { office: true, field: false } }, fieldAccDenied: true });
    await page.waitForFunction(() => /view=hiyari/.test(location.search) && typeof view !== 'undefined' && view === 'hy', null, { timeout: 20000 });
    t('断りの代わりにヒヤリを書く画面へ回す（事故報告書の表・関数は読まない）', await page.evaluate(() => document.getElementById('a-app').hidden && !document.getElementById('a-hy').hidden)
      && log.filter(ACCISH).length === 0, log.filter(ACCISH).map((x) => x.name));
    t('画面のエラー 0（回した後）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 8. 現場の端末・現場のアカウントで事故報告書を開く（2026-12-18 本人指示「事務所と同じに全部」） —');
  {
    const log = [];
    const { ctx, page, errs } = await open(browser, server, { role: 'field', device: 'field', url: 'accident-report.html', log });
    await page.waitForFunction(() => typeof view !== 'undefined' && view === 'app' && !document.getElementById('a-app').hidden, null, { timeout: 20000 });
    await page.waitForFunction(() => window.__accLoaded || document.querySelector('#a-recent li, #a-recent .row, #a-recent button') !== null, null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const s8 = await page.evaluate(() => ({ title: document.title, app: document.getElementById('a-app').hidden, hy: document.getElementById('a-hy').hidden,
      hyo: (document.getElementById('a-hy-office').closest('section') || {}).hidden, due: localStorage.getItem('acc_menu_due') }));
    t('事故報告書の画面が開く（ヒヤリの画面へ回さない）', s8.app === false && s8.hy === true && !/view=hiyari/.test(await page.evaluate(() => location.search)), s8);
    t('事故報告書の一覧（acc_list）と期限の材料（表）を読みに行く', log.some((x) => x.name === 'acc_list') && log.some((x) => x.name === 'acc_reports'), log.map((x) => x.name));
    t('現場のログインではヒヤリの確かめの欄を出さない（確かめは事務所の仕事のまま）', s8.hyo === true, s8);
    t('現場の端末ではメニューの札の控え（acc_menu_due）を書かない', s8.due === null, s8.due);
    t('画面のエラー 0（現場の端末で事故報告書）', errs.length === 0, errs);
    await page.screenshot({ path: path.join(OUT, '8-field-accident.png'), fullPage: true });
    /* 入居者を選んで新しい報告を書き、保存する（入居者マスタの詳細は読まず、3 対象者は手で入れる） */
    log.length = 0;
    await page.click('#a-picks [data-act="pick"], [data-act="pick"]');
    await page.waitForFunction(() => typeof draft !== 'undefined' && draft && !loading, null, { timeout: 15000 });
    const s8b = await page.evaluate(() => ({ msg: document.getElementById('a-dmsg').textContent, missing: !!(master && master.missing) }));
    t('現場の端末では入居者マスタを読まず、「3 対象者は手で入れて」と出す（止まらない）', s8b.missing && /現場の端末では入居者マスタを読みません。/.test(s8b.msg) && /手で入れてください/.test(s8b.msg), s8b);
    t('入居者マスタ（res_get）・家族の連絡先を読みに行かない', !log.some((x) => /res_get|res_family|getSection/.test(x.name + ' ' + (typeof x.body === 'string' ? x.body : JSON.stringify(x.body || '')))), log.map((x) => x.name));
    await page.evaluate(() => { draft.data.occurDate = draft.data.occurDate || '2026-12-17'; });
    await page.click('#a-save');
    await page.waitForFunction(() => !saving, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const s8c = await page.evaluate(() => ({ dirty: isDirty_(), msg: document.getElementById('a-msg').textContent + ' ' + document.getElementById('a-dmsg').textContent, id: draft && draft.id }));
    t('現場の端末で事故報告書を保存できる（acc_save を呼び、保存した報告に番号が付く）', log.some((x) => x.name === 'acc_save') && !s8c.dirty && !!s8c.id, { s8c, log: log.map((x) => x.name) });
    t('保存しても現場の端末にメニューの札の控え（acc_menu_due）を書かない', await page.evaluate(() => localStorage.getItem('acc_menu_due') === null));
    t('画面のエラー 0（現場の端末で保存）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 9. 事務所の用途の端末で、現場のアカウントが事故報告書を開いて入居者を選ぶ（反証レビュー 2026-12-18） —');
  {
    const log = [];
    const { ctx, page, errs } = await open(browser, server, { role: 'field', device: 'office', url: 'accident-report.html', log });
    await page.waitForFunction(() => typeof view !== 'undefined' && view === 'app' && !document.getElementById('a-app').hidden, null, { timeout: 20000 });
    await page.waitForSelector('[data-act="pick"]', { timeout: 20000 });
    log.length = 0;
    await page.click('[data-act="pick"]');
    await page.waitForFunction(() => typeof draft !== 'undefined' && draft && !loading, null, { timeout: 15000 });
    const s9 = await page.evaluate(() => ({ msg: document.getElementById('a-dmsg').textContent, missing: !!(master && master.missing), field: fieldSide_() }));
    t('現場のアカウントでは入居者マスタの詳細（res_get）を読まず、「手で入れて」と出す（保険者を施設の市で上書きしない）', s9.missing && s9.field && /現場のアカウントでは入居者マスタを読みません。/.test(s9.msg) && !log.some((x) => /res_get|res_family/.test(x.name)), { s9, log: log.map((x) => x.name) });
    t('画面のエラー 0（事務所の端末の現場のアカウント）', errs.length === 0, errs);
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
if (fail) process.exitCode = 1;
