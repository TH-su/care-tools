/* check/voice_note_e2e.mjs — 「話して残す」の通しの試験（2026-12-23 本人指示）
 *   node check/voice_note_e2e.mjs
 * 偽のマイク・偽の共通 DB・架空データだけで、話す→送る→届く→直して確定する→消す を画面のボタンから通す。
 * 事務所の申送ビューアの帯（現場の端末では出ない・0件では出ない・窓で確定できる）も見る。絵は check/out/voice_note/ */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
import * as FX from './fixtures/voice-note.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), OUT = ensureDir(path.join(HERE, 'out', 'voice_note'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const EMPTY = { ok: true, waiting: 0, oldest: null, failed: [], items: [], people: [] };
const now = () => new Date(Date.now() - 60000).toISOString();

async function open(br, srv, url, st, o = {}) {
  const ctx = await br.newContext({ viewport: o.vp || { width: 1000, height: 1100 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', permissions: o.noMic ? [] : ['microphone'], ...(o.ua ? { userAgent: o.ua, hasTouch: true } : {}) });
  st.log = st.log || [];
  for (const r of FX.routesFor(st)) await ctx.route(r.match, r.handle);
  await ctx.route('https://script.google.com/**', (r) => { st.log.push({ name: 'GAS', body: null }); return r.abort(); });
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, Object.assign({}, FX.storage, o.storage || {}));
  if (o.init) await ctx.addInitScript(o.init);
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && /Content Security/.test(m.text())) errs.push(m.text()); });
  await page.goto(srv.url + '/' + url);
  return { ctx, page, errs };
}
const kept = (page) => page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href);
const calls = (st, n) => st.log.filter((x) => x.name === n);

const srv = await startServer(ROOT);
const br = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
try {
  console.log('\n— 1. 現場の端末で話して送る —');
  {
    const st = { role: 'field', list: EMPTY, answers: { vn_send: { ok: true, id: 'clip-1' }, vn_drop: { ok: true } } };
    const { ctx, page, errs } = await open(br, srv, 'voice-note.html', st);
    await page.waitForSelector('#v-start:visible', { timeout: 20000 });
    t('保管の日数と、外部の AI へ送らないことが出る', /7日で録音を消します.*14日で消えます/.test(await page.innerText('#v-days')) && /外部の AI へは送りません/.test(await page.innerText('#v-days')));
    await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(2300);
    await page.screenshot({ path: path.join(OUT, '1-rec.png'), fullPage: true });
    st.list = Object.assign({}, EMPTY, { waiting: 1, oldest: now() });
    await page.click('#v-end'); await page.waitForFunction(() => /送りました/.test(document.getElementById('v-say').textContent), null, { timeout: 15000 });
    const s = calls(st, 'vn_send')[0].body;
    t('送る形: 種類は申し送り・秒・形・日数・印', s.p_kind === 'handover' && s.p_secs >= 2 && s.p_secs <= 4 && s.p_mime === 'audio/webm' && s.p_audio_days === 7 && s.p_draft_days === 14 && /^vn-[0-9a-f]{32}$/.test(s.p_req), Object.assign({}, s, { p_audio: s.p_audio.length }));
    t('録音の中身がある（webm の頭）', Buffer.from(s.p_audio, 'base64').subarray(0, 4).toString('hex') === '1a45dfa3');
    await page.waitForFunction(() => /1本/.test(document.getElementById('v-list').innerText));
    t('マイクは止まっている・送っていない物は無い', await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return !e.defaultPrevented; }));
    await page.click('#v-undo-b'); await page.waitForFunction(() => /消しました/.test(document.getElementById('v-say').textContent));
    t('いま送った録音を消せる（ほかの方の声）', calls(st, 'vn_drop')[0].body.p_clip === 'clip-1' && calls(st, 'vn_drop')[0].body.p_reason === 'othervoice');
    /* やめる・送れない・送り直し */
    await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(1300); await page.click('#v-stop');
    t('やめると送らない', calls(st, 'vn_send').length === 1 && await page.isVisible('#v-start'));
    st.answers.vn_send = 'ABORT';
    await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(1300); await page.click('#v-end');
    await page.waitForSelector('#v-again:visible');
    t('送れない時は「送れたか確かめられません」・録音は画面に残る・黙って閉じない', /送れたか確かめられません/.test(await page.innerText('#v-msg')) && await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }));
    st.answers.vn_send = { ok: true, id: 'clip-2' }; await page.click('#v-again'); await page.waitForFunction(() => /送りました/.test(document.getElementById('v-say').textContent));
    const ss = calls(st, 'vn_send'); t('送り直しは同じ印（二重に入らない）', ss[ss.length - 1].body.p_req === ss[ss.length - 2].body.p_req);
    /* 録音中に画面が隠れた */
    await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(1300);
    const n0 = calls(st, 'vn_send').length;
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForSelector('#v-toss:visible'); t('画面が隠れたら録音を止め、勝手に送らない', calls(st, 'vn_send').length === n0); await page.click('#v-toss');
    t('端末・URL に録音・文字・氏名を残さない', !/青空|clip-|GkXf|vn-[0-9a-f]{8}/.test(await kept(page)));
    t('呼ぶのは vn_ と確かめだけ（名簿・GAS を読まない）', st.log.every((x) => /^(vn_|my_account|app_access_mine|\/functions\/v1\/su-report$|\/auth|\/rest\/v1\/allowed_accounts)/.test(x.name)), [...new Set(st.log.map((x) => x.name))]);
    t('エラー・CSP の断りなし', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 2. 届いた下書きを確定する（現場・iPhone 幅） —');
  {
    const at = now(), L = FX.listOf(at), st = { role: 'field', list: L, answers: { vn_audio: { ok: true, mime: 'audio/webm', audio: 'GkXfo' + 'A'.repeat(395) } } };
    st.answers.vn_confirm = (b) => { st.list = Object.assign({}, st.list, { items: st.list.items.filter((x) => x.id !== b.p_id) }); return { ok: true, note: 1 }; };
    st.answers.vn_reject = st.answers.vn_confirm;
    const { ctx, page, errs } = await open(br, srv, 'voice-note.html', st, { vp: { width: 390, height: 800 } });
    await page.waitForSelector('.su-vn-card', { timeout: 20000 });
    const c = page.locator('.su-vn-card');
    t('2件・決まった方は入っている・同じ姓は空で候補が先', await c.count() === 2 && await c.nth(0).locator('select').first().inputValue() === '1' && await c.nth(1).locator('select').first().inputValue() === ''
      && await c.nth(1).locator('optgroup').first().getAttribute('label') === '候補（読みが近い方）');
    t('横にはみ出さない', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    t('押す所は44px以上', await page.evaluate(() => [...document.querySelectorAll('#v-app button, .su-vn-in, .su-vn-rad')].filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().height >= 44)));
    t('録音が無い下書きは「もう聞けません」', /もう聞けません/.test(await c.nth(1).innerText()));
    await c.nth(0).getByText('録音を聞く').click(); await c.nth(0).locator('audio').waitFor(); t('録音を聞ける（blob・端末に残さない）', /^blob:/.test(await c.nth(0).locator('audio').getAttribute('src')));
    await page.screenshot({ path: path.join(OUT, '2-cards.png'), fullPage: true });
    await c.nth(1).getByText('この内容で確定する').click(); t('方を選ばないと確定できない', /どなたのこと/.test(await c.nth(1).locator('.su-vn-msg').innerText()) && !calls(st, 'vn_confirm').length);
    await c.nth(0).getByText('この内容で確定する').click(); t('記入者が空だと確定できない', /記入者/.test(await c.nth(0).locator('.su-vn-msg').innerText()) && !calls(st, 'vn_confirm').length);
    await c.nth(0).locator('textarea').fill('昼食は主食半分、副食は全量です。水分は200飲まれました。'); await c.nth(0).locator('input[type=text]').fill('見本 職員');
    t('直しがある間は黙って閉じない', await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }));
    await c.nth(0).getByText('この内容で確定する').click(); await page.waitForFunction(() => document.querySelectorAll('.su-vn-card').length === 1);
    const b = calls(st, 'vn_confirm')[0].body;
    t('送る中身: 番号・版・方・直した文・記入者・直した字2', b.p_id === 11 && b.p_rev === 1 && b.p_resident === 1 && /全量/.test(b.p_body) && b.p_reporter === '見本 職員' && b.p_dist === 2 && /^\d{4}-\d{2}-\d{2}$/.test(b.p_date), b);
    t('確定したと出る', /確定しました/.test(await page.innerText('#v-list')));
    await c.nth(0).getByText('ほかの方の声が入っている').click(); t('消す前に確かめる', /元に戻せません/.test(await c.nth(0).innerText()) && !calls(st, 'vn_reject').length);
    await c.nth(0).getByText('録音ごと消す').click(); await page.waitForFunction(() => document.querySelectorAll('.su-vn-card').length === 0);
    t('録音ごと消す', calls(st, 'vn_reject')[0].body.p_reason === 'othervoice');
    t('端末に残さない', !/青空|見本 職員|主食/.test(await kept(page))); t('エラーなし', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 3. ほかの端末・断り —');
  {
    const st = { role: 'field', list: FX.listOf(now()), answers: { vn_confirm: { ok: false, error: 'locked' } } };
    const { ctx, page } = await open(br, srv, 'voice-note.html', st); const c = page.locator('.su-vn-card'); await c.first().waitFor({ timeout: 20000 });
    await c.nth(0).locator('input[type=text]').fill('見本'); await c.nth(0).getByText('この内容で確定する').click();
    await page.waitForFunction(() => /締めた/.test(document.querySelector('.su-vn-card .su-vn-msg').textContent)); t('締めた日は確定できないと出て、下書きは残る', await c.count() === 2);
    st.answers.vn_confirm = { ok: false, error: 'conflict' }; st.list = Object.assign({}, st.list, { items: st.list.items.slice(1) });
    await c.nth(0).getByText('この内容で確定する').click(); await page.waitForFunction(() => document.querySelectorAll('.su-vn-card').length === 1);
    t('先に確定されていた時は「確定しました」と言わない', /ほかの端末で先に/.test(await page.innerText('#v-list')) && !/確定しました。/.test(await page.innerText('#v-list'))); await ctx.close();
    const s2 = { role: 'field', list: EMPTY, answers: { vn_list: { __code: 404, body: { code: 'PGRST202', message: 'x' } } } };
    const p2 = await open(br, srv, 'voice-note.html', s2); await p2.page.waitForFunction(() => /まだ使えません/.test(document.getElementById('v-list').innerText), null, { timeout: 20000 });
    t('共通 DB にまだ関数が無い時は話し始められない', await p2.page.isDisabled('#v-start')); await p2.ctx.close();
    const s3 = { role: 'field', list: EMPTY }; const p3 = await open(br, srv, 'voice-note.html', s3, { init: () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('x', 'NotAllowedError')); } });
    await p3.page.waitForSelector('#v-start:visible', { timeout: 20000 }); await p3.page.click('#v-start'); await p3.page.waitForFunction(() => /許可がありません/.test(document.getElementById('v-msg').textContent));
    t('マイクの許可が無い時は直し方を出す', await p3.page.isVisible('#v-start')); await p3.ctx.close();
  }
  const hide = (page, on) => page.evaluate((v) => { Object.defineProperty(document, 'hidden', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  const talk = async (page) => { await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(1300); };
  const say = (page) => page.evaluate(() => document.getElementById('v-say').textContent + document.getElementById('v-msg').textContent);
  console.log('\n— 3b. 反証レビューで見つかった場面（2026-12-23） —');
  {
    const st = { role: 'field', list: EMPTY, answers: { vn_send: 'ABORT', vn_drop: { ok: true } } };
    const { ctx, page, errs } = await open(br, srv, 'voice-note.html', st); await page.waitForSelector('#v-start:visible', { timeout: 20000 });
    await talk(page); await page.click('#v-end'); await page.waitForSelector('#v-toss:visible');
    await page.click('#v-toss'); await page.waitForFunction(() => /消せたか確かめられません/.test(document.getElementById('v-msg').textContent));
    t('答えが届かなかった録音を消す時、確かめられない間は「消した」と言わずボタンを残す', await page.isVisible('#v-toss') && !/残っていません/.test(await say(page)));
    st.answers.vn_send = { ok: true, id: 'clip-9', unchanged: true }; await page.click('#v-toss'); await page.waitForSelector('#v-start:visible');
    const ks = calls(st, 'vn_send').map((x) => x.body.p_req), dr = calls(st, 'vn_drop');
    t('つながったら同じ印で番号をもらい、置き場からも消す', new Set(ks).size === 1 && dr.length === 1 && dr[0].body.p_clip === 'clip-9' && /置き場にも残っていません/.test(await say(page)));
    await talk(page); await page.click('#v-end'); await page.waitForSelector('#v-undo-b:visible'); st.answers.vn_drop = 'ABORT'; await page.click('#v-undo-b');
    await page.waitForFunction(() => /まだ消せていません/.test(document.getElementById('v-msg').textContent)); t('いま送った録音を消せなかった時は、ボタンが残る', await page.isVisible('#v-undo-b') && await page.isEnabled('#v-undo-b'));
    st.answers.vn_drop = { ok: true }; await page.click('#v-undo-b'); await page.waitForSelector('#v-undo-b', { state: 'hidden' }); t('押し直すと消える', calls(st, 'vn_drop').length === 3);
    await talk(page); await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    t('離れて戻った時は「録音は残っていません」と出し、話し直せる', await page.isVisible('#v-start') && /残っていません。もう一度話して/.test(await say(page)));
    await page.evaluate(() => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = (o) => new Promise((ok) => { window.__give = () => g(o).then(ok); }); });
    await page.click('#v-start'); await page.waitForSelector('#v-ask-b:visible'); await hide(page, true); await page.evaluate(() => window.__give()); await page.waitForTimeout(500);
    t('許可を待つ間に画面が隠れたら、録音を始めない', !(await page.isVisible('#v-end')) && /始めませんでした/.test(await say(page))); await hide(page, false);
    await page.click('#v-start'); await page.click('#v-ask-b'); t('許可を待つ間にやめられる', await page.isVisible('#v-start'));
    t('エラーなし', errs.length === 0, errs); await ctx.close();
  }
  {
    const L = FX.listOf(now()); L.items[1].clip = 'c1'; const st = { role: 'field', list: L, answers: { vn_reject: { ok: true } } };
    const { ctx, page } = await open(br, srv, 'voice-note.html', st); const c = page.locator('.su-vn-card'); await c.first().waitFor({ timeout: 20000 });
    await c.nth(1).locator('textarea').fill('書きかけ'); st.list = EMPTY; await c.nth(0).getByText('ほかの方の声が入っている').click(); await c.nth(0).getByText('録音ごと消す').click();
    await page.waitForFunction(() => document.querySelectorAll('.su-vn-card').length === 0); t('録音ごと消すと、同じ録音の書きかけの下書きも画面から消える', !/書きかけ/.test(await page.innerText('#v-list')));
    await ctx.close();
    const s2 = { role: 'field', list: FX.listOf(now()), answers: { vn_send: { ok: true, id: 'x' } } }; const p2 = await open(br, srv, 'voice-note.html', s2); await p2.page.locator('.su-vn-card').first().waitFor({ timeout: 20000 });
    await p2.page.locator('.su-vn-card textarea').first().fill('前の人の書きかけ'); await talk(p2.page); await hide(p2.page, true); await p2.page.waitForSelector('#v-toss:visible');
    s2.list = EMPTY; await p2.page.evaluate(() => { const k = Object.keys(localStorage).find((x) => /auth-token$/.test(x)); const v = JSON.parse(localStorage.getItem(k)); v.user.id = 'other'; localStorage.setItem(k, JSON.stringify(v)); });
    await hide(p2.page, false); await p2.page.waitForFunction(() => document.querySelectorAll('.su-vn-card').length === 0);
    await p2.page.click('#v-again'); t('別の人に変わったら、前の人の下書きを残さず、録音も送らない', !calls(s2, 'vn_send').length && /ログインしている人が変わった/.test(await say(p2.page))); await p2.ctx.close();
    const L3 = FX.listOf(now()); L3.people = L3.people.map((p) => p.id === 6 ? Object.assign({}, p, { room: '105' }) : p); const s3 = { role: 'field', list: L3 }; const p3 = await open(br, srv, 'voice-note.html', s3); await p3.page.locator('.su-vn-card').first().waitFor({ timeout: 20000 });
    t('同じ名字・同じ居室の方は選べず、事務所での確定を案内する', await p3.page.evaluate(() => [...document.querySelectorAll('.su-vn-card')[1].querySelectorAll('option')].filter((o) => /^見本/.test(o.textContent)).every((o) => o.disabled)) && /事務所の人に/.test(await p3.page.locator('.su-vn-card').nth(1).innerText())); await p3.ctx.close();
  }
  {
    const st = { role: 'field', list: Object.assign({}, EMPTY, { failed: [{ clip: 'f1', at: new Date(now()).toISOString(), secs: 9, err: 'whisper' }, { clip: 'f2', at: new Date(now()).toISOString(), secs: 1, err: 'empty' }] }), answers: { vn_retry: { ok: true } } };
    const { ctx, page } = await open(br, srv, 'voice-note.html', st); const b = page.getByText('もう一度文字にする'); await b.first().waitFor({ timeout: 20000 });
    t('やり直しのボタンは、声の無い録音には出ない', (await b.evaluateAll((x) => x.map((n) => n.offsetParent !== null).join())) === 'true,false'); st.list = EMPTY; await b.first().click();
    await page.waitForFunction(() => /もう一度、文字にする順番に入れました/.test(document.getElementById('v-list').textContent)); t('もう一度文字にする → 録音の番号だけを送る', JSON.stringify(calls(st, 'vn_retry').map((x) => x.body)) === '[{"p_clip":"f1"}]'); await ctx.close();
  }
  {
    /* 文字にできなかった録音・30分超え・Mac の最後の時刻（2026-12-31 本人指示） */
    const F = { clip: 'clip-7', at: now(), secs: 12, err: 'empty', again: true };
    const st = { role: 'field', list: EMPTY, answers: { vn_send: { ok: true, id: 'clip-7' } } }, { ctx, page, errs } = await open(br, srv, 'voice-note.html', st); await page.waitForSelector('#v-start:visible', { timeout: 20000 });
    st.list = Object.assign({}, EMPTY, { waiting: 1, oldest: now(), late: 0, macSeen: now() }); await talk(page); await page.click('#v-end'); await page.waitForFunction(() => /1本/.test(document.getElementById('v-list').innerText));
    t('現場の端末には、Mac の最後の時刻を出さない', !/最後に見に来た/.test(await page.innerText('#v-list')));
    const L = FX.listOf(now()); st.list = Object.assign({}, L, { failed: [F] }); await page.waitForFunction(() => /いま送った録音は、文字にできませんでした。もう一度話してください。/.test(document.getElementById('v-msg').textContent), null, { timeout: 9000 });
    t('いま送った録音が失敗したら、話した人の画面にその場で出る', await page.isVisible('#v-start') && /の録音（12秒）は、文字にできませんでした。もう一度話してください。（声を聞き取れませんでした）/.test(await page.innerText('#v-list')));
    t('失敗の知らせは、届いた下書きより上', await page.evaluate(() => { const c = [...document.querySelectorAll('.su-vn-card')]; return c.length === 3 && /文字にできませんでした/.test(c[0].innerText); }));
    await page.screenshot({ path: path.join(OUT, '3b-failed.png'), fullPage: true });
    /* 反証レビュー（2027-01-01）: やり直しの後・通信が切れた後・続けて話した時も、結果を見に行く */
    st.answers.vn_retry = { ok: true }; const W = Object.assign({}, EMPTY, { waiting: 1, oldest: now(), late: 0 }); st.list = W; await page.getByText('もう一度文字にする').click(); await page.waitForFunction(() => /順番に入れました/.test(document.getElementById('v-list').textContent));
    st.list = Object.assign({}, EMPTY, { failed: [F] }); await page.waitForFunction(() => /先に送った録音は、文字にできませんでした/.test(document.getElementById('v-msg').textContent), null, { timeout: 9000 }); t('「もう一度文字にする」の後も見回りが続き、また失敗したら知らせる', true);
    st.answers.vn_send = { ok: true, id: 'clip-8' }; st.answers.vn_list = 'ABORT'; await talk(page); await page.click('#v-end'); await page.waitForFunction(() => /通信できませんでした/.test(document.getElementById('v-list').innerText)); delete st.answers.vn_list;
    st.list = Object.assign({}, EMPTY, { failed: [Object.assign({}, F, { clip: 'clip-8' })] }); await page.waitForFunction(() => /いま送った録音は、文字にできませんでした/.test(document.getElementById('v-msg').textContent), null, { timeout: 9000 }); t('送った直後の読み直しが通信で切れても、見回りが続いて知らせる', true);
    st.list = W; st.answers.vn_send = { ok: true, id: 'clip-a' }; await talk(page); await page.click('#v-end'); await page.waitForFunction(() => /送りました/.test(document.getElementById('v-say').textContent)); await talk(page);
    st.list = Object.assign({}, W, { failed: [Object.assign({}, F, { clip: 'clip-a' })] }); await page.waitForTimeout(3500); t('次の録音を話している間は知らせを割り込ませない', !/文字にできませんでした/.test(await say(page)));
    st.answers.vn_send = { ok: true, id: 'clip-b' }; await page.click('#v-end'); await page.waitForFunction(() => /先に送った録音は、文字にできませんでした/.test(document.getElementById('v-msg').textContent), null, { timeout: 9000 }); t('続けて話しても、1本目の失敗を知らせる', await page.isVisible('#v-undo-b')); t('エラーなし', errs.length === 0, errs); await ctx.close();
    const s2 = { role: 'office', list: Object.assign({}, EMPTY, { waiting: 2, oldest: new Date(Date.now() - 3600000).toISOString(), late: 1, macSeen: new Date(Date.now() - 3000000).toISOString() }) };
    const p2 = await open(br, srv, 'voice-note.html', s2, { storage: { su_device_role: 'office' } }); await p2.page.waitForFunction(() => /最後に見に来た/.test(document.getElementById('v-list').innerText), null, { timeout: 20000 });
    t('事務所の画面: 30分超えの数と、Mac の最後の時刻・電源の案内', /そのうち 1本は、30分を超えても文字になっていません/.test(await p2.page.innerText('#v-list')) && /文字にする Mac が最後に見に来た時刻: \d+月\d+日.*5分より長く来ていません/.test(await p2.page.innerText('#v-list')));
    await p2.page.screenshot({ path: path.join(OUT, '3b-late.png'), fullPage: true }); await p2.ctx.close();
    const p3 = await open(br, srv, 'moushiokuri-viewer.html', { role: 'office', list: s2.list }, { storage: { su_device_role: 'office' } }); await p3.page.waitForSelector('.su-vn-band:visible', { timeout: 20000 });
    t('申送ビューアの帯: 下書きが0件でも、30分超えだけで出る', /30分を超えても文字になっていない録音が 1本あります/.test(await p3.page.innerText('.su-vn-band'))); await p3.ctx.close();
    const s4 = { role: 'office', list: EMPTY }, p4 = await open(br, srv, 'moushiokuri-viewer.html', s4, { storage: { su_device_role: 'office' }, init: () => { window.__t = 0; const n = Date.now; Date.now = () => n() + window.__t; } });
    await p4.page.waitForFunction(() => document.querySelector('.su-vn-band')); await p4.page.waitForTimeout(2500); const c0 = calls(s4, 'vn_list').length; s4.list = Object.assign({}, EMPTY, { failed: [F] }); await p4.page.waitForTimeout(6000);
    const c1 = calls(s4, 'vn_list').length; await p4.page.evaluate(() => { window.__t = 130000; }); await p4.page.waitForSelector('.su-vn-band:visible', { timeout: 9000 });
    t('開いたままの申送ビューアでも、2分ごとに見て知らせが出る（それより短い間には聞かない）', c0 === 1 && c1 === 1 && /文字にできなかった録音が 1本/.test(await p4.page.innerText('.su-vn-band')), [c0, c1]); await p4.ctx.close();
  }
  console.log('\n— 3c. マイクから音が来ない（2026-12-24） —');
  {
    /* 1つ目のマイクは無音・ほかを選ぶと音の来る偽のマイク */
    const mute = () => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__asked = []; navigator.mediaDevices.getUserMedia = (o) => { window.__asked.push(o.audio.deviceId || null); return o.audio.deviceId ? g(o) : Promise.resolve(new AudioContext().createMediaStreamDestination().stream); }; };
    const st = { role: 'field', list: EMPTY, answers: { vn_send: { ok: true, id: 'q1' } } };
    const { ctx, page, errs } = await open(br, srv, 'voice-note.html', st, { init: mute, vp: { width: 390, height: 664 } }); await page.waitForSelector('#v-start:visible', { timeout: 20000 });
    await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(1300); t('始めてすぐは、無音と言わない', !(await page.isVisible('#v-quiet')));
    await page.waitForSelector('#v-quiet:visible', { timeout: 6000 }); await page.waitForSelector('#v-mics button');
    t('3秒たっても無音なら、その場で知らせ、ほかのマイクを並べる', /マイクに声がまだ届いていません/.test(await page.innerText('#v-quiet')) && await page.locator('#v-mics button').count() >= 1);
    t('知らせも「話し終わった」も iPhone の1画面（390×664）に見える', await page.evaluate(() => { const q = document.querySelector('#v-quiet strong').getBoundingClientRect(), e = document.getElementById('v-end').getBoundingClientRect(); return q.top >= 0 && q.bottom <= innerHeight && e.top >= 0 && e.bottom <= innerHeight; }));
    t('横にはみ出さない・押す所は44px以上', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#v-rec button')].every((e) => e.getBoundingClientRect().height >= 44)));
    await page.screenshot({ path: path.join(OUT, '3c-quiet.png'), fullPage: true });
    await page.click('#v-end'); await page.waitForSelector('#v-toss:visible');
    t('最後まで無音なら、勝手に送らず理由を出す', !calls(st, 'vn_send').length && /まだ送っていません。.*棒が動いていた時は「この録音を送る」/.test(await say(page))); await page.click('#v-toss');
    await page.click('#v-start'); await page.waitForSelector('#v-mics button', { timeout: 9000 }); await page.locator('#v-mics button').first().click(); await page.waitForFunction(() => window.__asked.length === 3 && !document.getElementById('v-rec').hidden);
    t('別のマイクを押すと録り直し、名前が出る', !!(await page.evaluate(() => window.__asked[2] && window.__asked[2].exact)) && /使っているマイク：./.test(await page.innerText('#v-mic')) && /0:0[01]/.test(await page.innerText('#v-clock')));
    await page.waitForTimeout(4000); t('音が来れば知らせは出ず、棒が動く', !(await page.isVisible('#v-quiet')) && await page.evaluate(() => new Promise((ok) => { let m = 0, n = 0; const i = setInterval(() => { m = Math.max(m, parseFloat(document.getElementById('v-lv').style.width)); if (++n > 20) { clearInterval(i); ok(m > 20); } }, 100); })));
    await page.screenshot({ path: path.join(OUT, '3c-ok.png'), fullPage: true });
    await page.click('#v-end'); await page.waitForFunction(() => /送りました/.test(document.getElementById('v-say').textContent)); t('音のある録音は1回で送る', calls(st, 'vn_send').length === 1);
    t('選んだマイクは次も使い、いつものマイクに戻せる', /次も「Fake/.test(await page.innerText('#v-dev'))); await page.click('#v-dev-b'); await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(2000);
    t('戻すと、いつものマイクで録る', await page.evaluate(() => window.__asked[3] === null)); await hide(page, true); await page.waitForSelector('#v-toss:visible');
    t('画面が隠れて止まった無音の録音も、無音だったと伝える', /画面が隠れたため.*声が入っていなかったようです/.test(await say(page))); await page.click('#v-toss'); await hide(page, false);
    await page.click('#v-start'); await page.waitForSelector('#v-end:visible'); await page.waitForTimeout(1700); await page.click('#v-end'); await page.waitForSelector('#v-toss:visible'); t('3秒より短い無音の録音も、勝手に送らない', calls(st, 'vn_send').length === 1); await page.click('#v-toss');
    t('マイクの名前・番号を端末に残さない', !/deviceId|Fake/.test(await kept(page))); t('エラー・CSP の断りなし', errs.length === 0, errs); await ctx.close();
    {
      /* 始めは無音で知らせが出て、その後に音の仕組みだけが止まった（iPhone で起こり得る）。話した録音を「無音」と言わない */
      const hold = () => { const A = window.AudioContext; window.__ears = []; window.AudioContext = class extends A { constructor(o) { super(o); window.__ears.push(this); } }; navigator.mediaDevices.getUserMedia = () => Promise.resolve(new A().createMediaStreamDestination().stream); };
      const s4 = { role: 'field', list: EMPTY, answers: { vn_send: { ok: true, id: 'q4' } } }, p4 = await open(br, srv, 'voice-note.html', s4, { init: hold }); await p4.page.waitForSelector('#v-start:visible', { timeout: 20000 });
      await p4.page.click('#v-start'); await p4.page.waitForSelector('#v-quiet:visible', { timeout: 9000 }); await p4.page.evaluate(() => window.__ears[0].suspend()); await p4.page.waitForSelector('#v-quiet', { state: 'hidden', timeout: 4000 });
      t('測りが途中で止まったら、知らせと棒を引っ込める', await p4.page.evaluate(() => getComputedStyle(document.getElementById('v-meter')).visibility === 'hidden')); await p4.page.waitForTimeout(1600);
      await p4.page.evaluate(() => window.__ears[0].resume()); await p4.page.waitForTimeout(700); await p4.page.click('#v-end'); await p4.page.waitForFunction(() => /送りました/.test(document.getElementById('v-say').textContent));
      t('測りがとぎれた録音は、無音と決めつけずに送る', calls(s4, 'vn_send').length === 1); await p4.ctx.close();
      /* 選んだマイクが抜けた・同じ部品につながった別のマイク */
      const pull = () => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); let n = 0; navigator.mediaDevices.getUserMedia = (o) => { n++; return !o.audio.deviceId ? Promise.resolve(new AudioContext().createMediaStreamDestination().stream) : Promise.reject(new DOMException('x', 'OverconstrainedError')); }; navigator.mediaDevices.enumerateDevices = () => Promise.resolve([{ kind: 'audioinput', label: '見本のマイク1', deviceId: 'a1', groupId: 'g' }, { kind: 'audioinput', label: '見本のマイク2', deviceId: 'a2', groupId: 'g' }]); };
      const s5 = { role: 'field', list: EMPTY }, p5 = await open(br, srv, 'voice-note.html', s5, { init: pull }); await p5.page.waitForSelector('#v-start:visible', { timeout: 20000 });
      await p5.page.click('#v-start'); await p5.page.waitForSelector('#v-mics button', { timeout: 9000 }); t('同じ部品につながったマイクも並ぶ', await p5.page.locator('#v-mics button').count() === 2);
      await p5.page.locator('#v-mics button').first().click(); await p5.page.waitForFunction(() => /選んだマイクが見つかりません/.test(document.getElementById('v-msg').textContent)); t('抜けたマイクは忘れて、いつものマイクに戻す', !(await p5.page.isVisible('#v-dev'))); await p5.ctx.close();
    }
    /* 測れない端末（音の仕組みが無い・動かない）では、今までどおり送る */
    for (const [n, f] of [['無い', () => { delete window.AudioContext; delete window.webkitAudioContext; }], ['動かない', () => { AudioContext.prototype.resume = () => Promise.reject(new Error('x')); Object.defineProperty(BaseAudioContext.prototype, 'state', { get: () => 'suspended' }); }]]) {
      const s2 = { role: 'field', list: EMPTY, answers: { vn_send: { ok: true, id: 'q2' } } }; const p2 = await open(br, srv, 'voice-note.html', s2, { init: f }); await p2.page.waitForSelector('#v-start:visible', { timeout: 20000 });
      await p2.page.click('#v-start'); await p2.page.waitForSelector('#v-end:visible'); await p2.page.waitForTimeout(3800); const q = await p2.page.isVisible('#v-quiet') || await p2.page.evaluate(() => getComputedStyle(document.getElementById('v-meter')).visibility !== 'hidden');
      await p2.page.click('#v-end'); await p2.page.waitForFunction(() => /送りました/.test(document.getElementById('v-say').textContent)); t('音の仕組みが' + n + '端末では、無音と言わず棒も出さずに送る', !q && calls(s2, 'vn_send').length === 1); await p2.ctx.close();
    }
  }
  console.log('\n— 3d. 話しながら字が出る欄（2026-12-31） —');
  {
    const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1';
    const st = { role: 'field', list: EMPTY, answers: { vn_write: 'ABORT' } };
    const { ctx, page, errs } = await open(br, srv, 'voice-note.html', st, { ua: UA, vp: { width: 390, height: 800 } });
    const msg = () => page.innerText('#v-live-w');
    await page.waitForSelector('#v-live-open:visible', { timeout: 20000 }); await page.click('#v-live-open');
    t('開くと欄に印が入り、押し方が出る', await page.evaluate(() => document.activeElement.id === 'v-live-t') && /キーボードのマイクの印/.test(await msg()));
    await page.click('#v-live-b'); await page.waitForFunction(() => document.getElementById('v-live-msg').textContent); t('空では送らない', /まだ字が入っていません/.test(await msg()) && !calls(st, 'vn_write').length);
    await page.fill('#v-live-t', 'えーと、青空さん、歩行機で食堂へ。体温37.4分');
    t('横にはみ出さない・押す所は44px以上', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#v-live-w button, #v-live-t')].filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().height >= 44)));
    await page.screenshot({ path: path.join(OUT, '3d-live.png'), fullPage: true });
    t('書いた文がある間は黙って閉じない', await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }));
    await page.click('#v-live-b'); await page.waitForFunction(() => /通信できませんでした/.test(document.getElementById('v-live-msg').textContent)); t('届いたか分からない時は文が残り、直せない（2件にならない）・もう一度送るが出る', /歩行機/.test(await page.inputValue('#v-live-t')) && await page.evaluate(() => document.getElementById('v-live-t').readOnly) && /もう一度送る/.test(await msg()));
    const L = FX.listOf(now()); L.items = [Object.assign({}, L.items[0], { typed: true, audio: false, body: '青空さん、歩行器で食堂へ。体温37.4度' })];
    st.answers.vn_write = { ok: true, id: 'w1' }; st.list = L; await page.click('#v-live-b'); await page.waitForSelector('.su-vn-card');
    const w = calls(st, 'vn_write').map((x) => x.body);
    t('直した文と元の文を、同じ印で送り直す・録音は送らない', w.length === 2 && w[0].p_req === w[1].p_req && w[1].p_body === '青空さん、歩行器で食堂へ。体温37.4度' && /歩行機/.test(w[1].p_said) && w[1].p_draft_days === 14 && !calls(st, 'vn_send').length, w[1]);
    t('欄は空に戻り、下書きに録音の案内を出さない', await page.inputValue('#v-live-t') === '' && !/もう聞けません|録音を聞く|ほかの方の声/.test(await page.innerText('.su-vn-card')) && /読み直して/.test(await page.innerText('.su-vn-card')));
    await page.fill('#v-live-t', '前の人の文'); await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => /auth-token$/.test(x)); const v = JSON.parse(localStorage.getItem(k)); v.user.id = 'other'; localStorage.setItem(k, JSON.stringify(v)); });
    await page.click('#v-live-b'); await page.waitForFunction(() => document.getElementById('v-live-msg').textContent); t('別の人に変わったら、前の人の文を送らず消す', calls(st, 'vn_write').length === 2 && await page.inputValue('#v-live-t') === '' && /前の人の文は消しました/.test(await msg()));
    t('端末に残さない・エラーなし', !/青空|前の人の文/.test(await kept(page)) && errs.length === 0, errs); await ctx.close();
    const s3 = { role: 'field', list: EMPTY, answers: { vn_write: 'ABORT', vn_drop: { ok: true } } }, p3 = await open(br, srv, 'voice-note.html', s3, { ua: UA, vp: { width: 390, height: 800 } });
    await p3.page.waitForSelector('#v-live-open:visible', { timeout: 20000 }); await p3.page.click('#v-live-open'); await p3.page.fill('#v-live-t', '青空さん、良好');
    await p3.page.click('#v-live-b'); await p3.page.waitForFunction(() => /届いたか確かめられません/.test(document.getElementById('v-live-msg').textContent));
    s3.answers.vn_write = { ok: true, id: 'w9', unchanged: true }; await p3.page.click('#v-live-x'); await p3.page.waitForSelector('dialog.sud-dlg[open]'); await p3.page.waitForTimeout(500); /* 開いてすぐの押し間違いの守り */ await p3.page.click('.sud-btn.pri'); await p3.page.waitForSelector('#v-live-open:visible');
    t('届いたか分からない文をやめると、置き場からも消す', calls(s3, 'vn_drop').length === 1 && calls(s3, 'vn_drop')[0].body.p_clip === 'w9');
    await p3.page.click('#v-live-open'); await p3.page.click('#v-start'); await p3.page.waitForSelector('#v-rec:visible');
    t('録音の間は、この欄を使えない', await p3.page.evaluate(() => document.getElementById('v-live-t').disabled && document.getElementById('v-live-b').disabled)); await p3.ctx.close();
    const s2 = { role: 'field', list: EMPTY }, p2 = await open(br, srv, 'voice-note.html', s2, { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36' }); await p2.page.waitForSelector('#v-start:visible', { timeout: 20000 });
    t('Windows には出さない', !(await p2.page.isVisible('#v-live-w'))); await p2.ctx.close();
  }
  console.log('\n— 4. 事務所の申送ビューアの帯 —');
  {
    const L = FX.listOf(now()), st = { role: 'office', list: L, answers: { vn_stats: { ok: true, confirmed: 8, asis: 5, bodyFixed: 2, whoFixed: 2, chars: 200, charsFixed: 7, rejected: 1, expired: 0, failedClips: 0 } } };
    st.answers.vn_confirm = (b) => { st.list = Object.assign({}, st.list, { items: st.list.items.filter((x) => x.id !== b.p_id) }); return { ok: true, note: 1 }; };
    const { ctx, page, errs } = await open(br, srv, 'moushiokuri-viewer.html', st, { storage: { su_device_role: 'office' }, vp: { width: 1280, height: 900 } });
    await page.waitForSelector('.su-vn-band:visible', { timeout: 20000 });
    t('帯の文', /仕上げ番から 2件の申し送りが届いています/.test(await page.innerText('.su-vn-band')));
    await page.screenshot({ path: path.join(OUT, '4-band.png') }); await page.click('.su-vn-band button');
    await page.waitForFunction(() => /37.5％/.test(document.querySelector('.su-vn-win').innerText)); t('窓に2件と直した率', await page.locator('.su-vn-win .su-vn-card').count() === 2);
    await page.screenshot({ path: path.join(OUT, '5-window.png') });
    const c = page.locator('.su-vn-win .su-vn-card').first(); await c.locator('input[type=text]').fill('見本'); await c.getByText('この内容で確定する').click();
    await page.waitForFunction(() => document.querySelectorAll('.su-vn-win .su-vn-card').length === 1); await page.click('.su-vn-win-h button');
    t('確定した分だけ帯の件数が減る', /1件の申し送り/.test(await page.innerText('.su-vn-band'))); t('エラー・CSP の断りなし', errs.length === 0, errs);
    t('印刷には出さない', await (async () => { await page.emulateMedia({ media: 'print' }); return !(await page.isVisible('.su-vn-band')); })()); await ctx.close();
    for (const [nm, role, dev, list] of [['0件', 'office', 'office', EMPTY], ['現場の端末', 'field', 'field', L], ['事務所の端末の現場のアカウント', 'field', 'office', L]]) {
      const s = { role, list }; const p = await open(br, srv, 'moushiokuri-viewer.html', s, { storage: { su_device_role: dev } }); await p.page.waitForTimeout(2500);
      t(nm + 'では帯を出さない', !(await p.page.locator('.su-vn-band:visible').count()) && (role !== 'field' || !calls(s, 'vn_list').length)); await p.ctx.close();
    }
  }
} finally { await br.close(); if (srv.close) await srv.close(); }
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
