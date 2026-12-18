/* check/res_photo_e2e.mjs — 入居者マスタの顔写真と「🖼️ 写真つき一覧」（2026-12-02 本人指示）を、本物の画面と架空の入居者16名で通して確かめる。
 *
 *   node check/res_photo_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること（共通 DB 0147 の res_photo_get / res_photo_put / res_photo_del は、この試験の中の偽物＝メモリの表で答える）:
 *   1. 詳細画面: 写真が無い方は「写真なし」の枠と「📷 写真を貼る」。貼ると縮めた JPEG（長い辺 600px 以内）を p_rev=null で送り、枠に出る（読み上げの名前つき）
 *   2. 変える: 今の rev を添えて送る。ほかの端末で変わっていた（衝突）時は上書きし直さず、読み直して知らせる
 *   3. 外す: 確かめの窓の OK の後だけ、今の rev で外す
 *   4. 読めない形式は「この形式の写真は読めません…」と出し、送らない
 *   5. 関数がまだ無い（PGRST202）時は「この機能はまだ使えません（データベースの準備待ち）」と出し、貼るボタンを出さない
 *   6. 遅れて届いた前の方の写真を、次に開いた方の枠に出さない
 *   7. 写真つき一覧: 全員のカード・写真のある方だけ img・危険な文字の氏名もそのまま文字で出る・選んだ方だけにすると、その方の番号だけを読む
 *   8. 表示の選び（'all'/'pick'）だけが端末に残る。写真・氏名・番号は端末に残らない（localStorage・sessionStorage・IndexedDB）
 *   9. 写真つき一覧のまま読み込み直しても一覧が出る（原則11）・紙では選びの欄と帯が消え、カードはページをまたがない
 *  10. 現場の端末・ログインしていない端末では、写真の関数を1本も呼ばない
 *  12. 同意の記録（統合 0169・2026-12-06）: 同意の記録が無い方は「同意の記録なし」と出て貼るボタンが無い。「同意を記録する」で有無・日付・同意した方・書面を送ると貼れる。
 *      同意なしにすると確かめの窓の後に写真も消える。同意の関数がまだ無い時は今までどおり貼れる（1〜11 はその場面）
 *  13. 消す期限を過ぎた写真（管理者だけ）: 帯のボタンは管理者の時だけ出る。退去日から 90 日を過ぎた方・名簿に居ない方の写真は初めから選ばれ、
 *      期限の前の方は出ず、同意の記録の無い方は選ばれずに出る。確かめの窓の OK の後に選んだ写真だけを版つきで消す。紙には出さない
 *  11. ?view=pho&id=番号（フェイスシートの入口・2026-12-06）: 一覧がその方のカードの位置で開き、そのカードだけを目立たせる。
 *      番号は URL から外れ、端末に残らない。知らない番号・形の違う番号は一覧の先頭のまま。詳細画面は開かない。現場の端末では何もしない。
 *      「選んだ方だけ」の表示の端末では、その方を選んだ方に足して（メモリだけ）カードへ送る
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, parseArgs, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const HEAD = 'data:image/jpeg;base64,';
const DANGER = '架空<b>"見本\'&';   // 5人目の氏名（esc を確かめる・架空）
/* 共通 DB の写真の表の偽物（メモリだけ） */
const store = { rows: {}, calls: [], nofunc: false, delay: {}, revSeq: 0, consentOn: false, consent: {}, consentFail: false };
const rosterOnly = {};   /* 名簿（getRoster）の退去日だけを変える（控えの getBulk は変えない）・番号→退去日 */
function rpcAnswer(name, a, role) {
  if (store.nofunc) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
  const now = '2026-11-07T01:00:00+00:00';
  /* 0169 の同意と管理者の一覧（consentOn の時だけ。切ってある時は関数が無い＝0169 の前と同じ） */
  if (/^res_photo_(consent_get|consent_put|index)$/.test(name) && !store.consentOn) return { status: 404, body: { code: 'PGRST202', message: 'not served' } };
  if (name === 'res_photo_consent_get' && store.consentFail) return { status: 500, body: { code: 'XX000', message: 'x' } };
  if (name === 'res_photo_consent_get') {
    const ids = Array.isArray(a.p_ids) ? a.p_ids : [];
    return { body: { ok: true, rows: ids.filter((id) => store.consent[id]).map((id) => Object.assign({ id, at: now }, store.consent[id])) } };
  }
  if (name === 'res_photo_consent_put') {
    const c = store.consent[a.p_id];
    if (c && a.p_rev !== c.rev) return { body: { ok: false, conflict: true, rev: c.rev } };
    if (!c && a.p_rev != null) return { body: { ok: false, conflict: true, rev: null } };
    store.consent[a.p_id] = { agreed: a.p_agreed, on: a.p_on, by: a.p_by, doc: a.p_doc, rev: (c ? c.rev : 0) + 1 };
    let del = false;
    if (!a.p_agreed && store.rows[a.p_id]) { delete store.rows[a.p_id]; del = true; }
    return { body: { ok: true, rev: store.consent[a.p_id].rev, at: now, photoDeleted: del } };
  }
  if (name === 'res_photo_index') {
    if (role !== 'admin') return { status: 403, body: { code: '42501', message: 'denied' } };
    return { body: { ok: true, rows: Object.keys(store.rows).sort().map((id) => ({ id, rev: store.rows[id].rev, at: now,
      agreed: store.consent[id] ? store.consent[id].agreed : null, on: store.consent[id] ? store.consent[id].on : null })) } };
  }
  if (name === 'res_photo_put' && store.consentOn && !(store.consent[a.p_id] && store.consent[a.p_id].agreed)) return { body: { ok: false, error: 'noconsent' } };
  if (name === 'res_photo_get') {
    const ids = Array.isArray(a.p_ids) ? a.p_ids : [];
    if (ids.length > 300) return { body: { ok: false, error: 'toomany' } };
    return { body: { ok: true, rows: ids.filter((id) => store.rows[id]).map((id) => ({ id, photo: store.rows[id].photo, rev: store.rows[id].rev, at: now })) } };
  }
  const cur = store.rows[a.p_id];
  if (name === 'res_photo_put') {
    if (typeof a.p_photo !== 'string' || !a.p_photo.startsWith(HEAD) || a.p_photo.length > 400000) return { body: { ok: false, error: 'badphoto' } };
    if (cur && a.p_rev !== cur.rev) return { body: { ok: false, conflict: true, rev: cur.rev } };
    if (!cur && a.p_rev != null) return { body: { ok: false, conflict: true, rev: null } };
    const rev = ++store.revSeq;
    store.rows[a.p_id] = { photo: a.p_photo, rev };
    return { body: { ok: true, rev, at: now } };
  }
  if (name === 'res_photo_del') {
    if (!cur) return { body: { ok: true, deleted: false, rev: null } };
    if (a.p_rev !== cur.rev) return { body: { ok: false, conflict: true, rev: cur.rev } };
    delete store.rows[a.p_id];
    return { body: { ok: true, deleted: true, rev: cur.rev } };
  }
  return { status: 404, body: { code: 'PGRST202', message: 'not served' } };
}

const gasFail = { full: false, roster: false };
const SAMPLE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
async function open(opts) {
  const o = Object.assign({ role: 'office', login: true, width: 1280, view: null, q: '', numId: false, admin: false, outs: null }, opts || {});
  const ctx = await browser.newContext({ viewport: { width: o.width, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    /* 病名・定期薬の読み取りを失敗させる場面（gasFail.full） */
    if ((gasFail.full && (body.action === 'getListFull' || body.action === 'getResident')) || (gasFail.roster && body.action === 'getRoster')) return route.fulfill({ status: 500, contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: 'x' });
    const res = fx.respond(body);
    /* 5人目の氏名を危険な文字にする（名簿・一覧・1人ずつの全部で同じ） */
    const fix = (r) => { if (r && String(r.id) === 'R05') r.name = DANGER; if (o.numId && r && String(r.id) === 'R12') r.id = '912';
      if (o.outs && r && o.outs[String(r.id)] !== undefined) { r.active = false; r.dischargeDate = o.outs[String(r.id)]; } };   /* 退去の方（架空） */   /* 数字の番号の方（架空・本番の利用者No と同じ形） */
    if (res && res.roster) res.roster.forEach(fix);
    if (res && res.roster && body.action === 'getRoster') res.roster.forEach((r) => { if (r && rosterOnly[String(r.id)] !== undefined) { r.active = false; r.dischargeDate = rosterOnly[String(r.id)]; } });
    if (res && Array.isArray(res.rows)) res.rows.forEach(fix);
    if (res && res.record) fix(res.record);
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  /* 写真の関数だけをこの試験の偽物で答える（後に登録した方が先に効く） */
  await ctx.route(SB + '/rest/v1/rpc/res_photo_*', async (route) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = route.request().url().split('/rpc/')[1].split('?')[0];
    let a = {};
    try { a = JSON.parse(route.request().postData() || '{}'); } catch (e) { a = {}; }
    store.calls.push({ name, a, role: o.role, admin: o.admin });
    const ids = name === 'res_photo_get' ? (a.p_ids || []) : [a.p_id];
    const wait = Math.max(0, ...ids.map((id) => store.delay[id] || 0));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const x = rpcAnswer(name, a, o.admin ? 'admin' : 'office');
    return route.fulfill({ status: x.status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(x.body) });
  });
  if (o.admin) {
    await ctx.route(SB + '/rest/v1/rpc/my_account*', (route) => {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ role: 'admin', mfa: true }) });
    });
  }
  const st = Object.assign({}, fx.storage, { su_device_role: o.role });
  if (!o.login) delete st['sb-jhbernqawjrzqwrmqrih-auth-token'];
  if (o.view) st.rmaster_view = o.view;
  if (o.pick) st.rmaster_pho_mode = 'pick';
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e_init')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e_init', '1'); } }, st);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-11-07T10:00:00+09:00'));
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message)));
  await p.goto(srv.url + '/resident-master.html' + o.q, { waitUntil: 'load' });
  return { ctx, p, errs };
}
/* 画面の canvas で試験用の絵（PNG）を作る。透明の所を残す（白で塗ってから描くかを確かめる） */
async function pngOf(p, w, h) {
  const url = await p.evaluate(([w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    x.fillStyle = '#7f9bb3'; x.fillRect(0, 0, w / 2, h);
    return c.toDataURL('image/png');
  }, [w, h]);
  return Buffer.from(url.split(',')[1], 'base64');
}
async function openRes(p, id) {
  await p.evaluate((id) => openResident(id), id);
  await p.waitForFunction((id) => window.curResident && String(curResident.id) === id, id, { timeout: 15000 });
}
const lastCall = (name) => store.calls.filter((c) => c.name === name).slice(-1)[0];
const slotText = (p) => p.$eval('#viewBox .rph-box', (el) => el.textContent).catch(() => '');

try {
  /* ── 事務所PC・事務所のログイン ── */
  const { ctx, p, errs } = await open({});
  await p.waitForFunction(() => window.roster && roster.length > 0, null, { timeout: 20000 });
  await openRes(p, 'R01');
  await p.waitForFunction(() => { const b = document.querySelector('#viewBox .rph-box [data-rph="pick"]'); return b && /写真を貼る/.test(b.textContent); }, null, { timeout: 15000 });
  t('1. 写真の無い方は「写真なし」の枠と「📷 写真を貼る」', /写真なし/.test(await slotText(p)));

  const big = await pngOf(p, 1200, 900);
  await p.setInputFiles('#viewBox .rph-file', { name: 'test.png', mimeType: 'image/png', buffer: big });
  await p.waitForSelector('#viewBox .rph-box img.rph-img', { timeout: 15000 });
  const put1 = lastCall('res_photo_put');
  const dim = await p.evaluate((u) => new Promise((ok) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(im.naturalWidth - 2, 2, 1, 1).data; ok({ w: im.naturalWidth, h: im.naturalHeight, rgb: [d[0], d[1], d[2]] }); }; im.src = u; }), put1.a.p_photo);
  t('1b. 貼ると縮めた JPEG を p_rev=null で送る（長い辺 600px・透明の所は白）', put1 && put1.a.p_id === 'R01' && put1.a.p_rev === null && put1.a.p_photo.startsWith(HEAD) && dim.w === 600 && dim.h === 450 && dim.rgb.every((v) => v > 240), { rev: put1 && put1.a.p_rev, dim });
  const alt1 = await p.$eval('#viewBox .rph-img', (im) => im.alt);
  t('1c. 枠の写真に読み上げの名前「〇〇さんの写真」', /さんの写真$/.test(alt1), alt1);
  t('1d. 貼った後は「写真を変える」「写真を外す」', /写真を変える/.test(await slotText(p)) && /写真を外す/.test(await slotText(p)));
  await p.emulateMedia({ media: 'print' });
  const pr1 = await p.evaluate(() => ({ gl: getComputedStyle(document.querySelector('#viewBox .glance')).display, box: getComputedStyle(document.querySelector('#viewBox .rph-box')).display }));
  await p.emulateMedia({ media: 'screen' });
  t('1e. 詳細画面の紙には写真の枠もひと目カードも出ない（紙の様式は変えない）', pr1.gl === 'none' && pr1.box === 'none', pr1);

  /* 2. 変える（今の rev を添える） */
  /* 1回目の「写真を保存しました」がまだ出ていることがあるので、2回目の送信が届き、その答えで描き終わるまで待つ */
  const puts = () => store.calls.filter((c) => c.name === 'res_photo_put').length;
  await p.setInputFiles('#viewBox .rph-file', { name: 'test2.png', mimeType: 'image/png', buffer: await pngOf(p, 300, 400) });
  for (let i = 0; i < 300 && puts() < 2; i++) await p.waitForTimeout(50);
  await p.waitForFunction(() => { const b = document.querySelector('#viewBox [data-rph="pick"]'); return b && !b.disabled; }, null, { timeout: 15000 });
  const put2 = lastCall('res_photo_put');
  t('2. 写真を変える時は今の rev を添える', put2.a.p_rev === 1 && store.rows.R01.rev === 2, { rev: put2.a.p_rev });
  /* 衝突: ほかの端末で変わった（rev が進んだ） */
  const other = store.rows.R01.photo;   // 今の写真を別の端末で貼り直した写真とみなし、rev だけ進める
  store.rows.R01 = { photo: other, rev: 99 };
  const putsBefore = store.calls.filter((c) => c.name === 'res_photo_put').length;
  await p.setInputFiles('#viewBox .rph-file', { name: 'test3.png', mimeType: 'image/png', buffer: await pngOf(p, 200, 200) });
  await p.waitForFunction(() => /ほかの端末で写真が変わっていました/.test((document.querySelector('#viewBox .rph-box') || {}).textContent || ''), null, { timeout: 15000 });
  await p.waitForTimeout(300);
  const putsAfter = store.calls.filter((c) => c.name === 'res_photo_put').length;
  t('2b. 衝突の時は上書きし直さず（送るのは1回だけ）、読み直して知らせる', putsAfter - putsBefore === 1 && lastCall('res_photo_get').a.p_ids[0] === 'R01' && store.rows.R01.rev === 99, { putsAfter, putsBefore });

  /* 3. 外す（確かめの窓） */
  await p.click('#viewBox [data-rph="del"]');
  await p.waitForSelector('.sud-dlg[open] .sud-btn', { timeout: 5000 });
  const dialogMsg = await p.$eval('.sud-dlg[open] .sud-msg', (el) => el.textContent);
  /* 窓の押下は開いた直後を受けない作り（時計を止めた試験では押下が効かない）ので、キーで答える。Esc＝キャンセル */
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  t('3. 外す前に確かめの窓。キャンセルでは外さない', /写真を外します/.test(dialogMsg) && store.rows.R01 && !store.calls.some((c) => c.name === 'res_photo_del'), dialogMsg);
  await p.click('#viewBox [data-rph="del"]');
  await p.waitForSelector('.sud-dlg[open] .sud-btn.pri', { timeout: 5000 });
  await p.keyboard.press('Enter');   // 初めから OK に合っている
  await p.waitForFunction(() => /写真なし/.test((document.querySelector('#viewBox .rph-box') || {}).textContent || '') && !document.querySelector('#viewBox .rph-img'), null, { timeout: 15000 });
  const del1 = lastCall('res_photo_del');
  t('3b. OK の後に今の rev で外し、枠は「写真なし」に戻る', del1 && del1.a.p_id === 'R01' && del1.a.p_rev === 99 && !store.rows.R01, del1 && del1.a);

  /* 4. 読めない形式 */
  const putsB4 = store.calls.filter((c) => c.name === 'res_photo_put').length;
  await p.setInputFiles('#viewBox .rph-file', { name: 'x.heic', mimeType: 'image/heic', buffer: Buffer.from('not an image at all') });
  await p.waitForFunction(() => /この形式の写真は読めません/.test((document.querySelector('#viewBox .rph-box') || {}).textContent || ''), null, { timeout: 15000 });
  t('4. 読めない形式は知らせて送らない', store.calls.filter((c) => c.name === 'res_photo_put').length === putsB4);

  /* 6. 遅れて届いた前の方の写真を次の方に出さない */
  store.rows.R03 = { photo: store.rows.R01 ? store.rows.R01.photo : put1.a.p_photo, rev: 7 };
  store.delay.R03 = 1500;
  await openRes(p, 'R03');
  await p.waitForTimeout(200);
  await openRes(p, 'R04');
  await p.waitForTimeout(2000);
  const st6 = await p.evaluate(() => ({ id: String(curResident.id), img: !!document.querySelector('#viewBox .rph-img'), txt: (document.querySelector('#viewBox .rph-box') || {}).textContent || '' }));
  t('6. 遅れて届いた前の方の写真は、次に開いた方の枠に出さない', st6.id === 'R04' && !st6.img && /写真なし/.test(st6.txt), st6);
  store.delay = {};

  /* 5. 関数がまだ無い */
  store.nofunc = true;
  await openRes(p, 'R02');
  await p.waitForFunction(() => /準備待ち/.test((document.querySelector('#viewBox .rph-box') || {}).textContent || ''), null, { timeout: 15000 });
  t('5. 関数が無い時は「この機能はまだ使えません（データベースの準備待ち）」で、貼るボタンを出さない', !(await p.$('#viewBox [data-rph="pick"]')) && /この機能はまだ使えません（データベースの準備待ち）/.test(await slotText(p)));
  store.nofunc = false;
  if (shots) { fs.mkdirSync(shots, { recursive: true }); }

  /* 7. 写真つき一覧 */
  store.rows = {}; ['R01', 'R02', 'R05', 'R10'].forEach((id, i) => { store.rows[id] = { photo: put1.a.p_photo, rev: i + 1 }; });
  await p.evaluate(() => showScreen('list'));
  await p.click('.vtab[data-v="pho"]');
  await p.waitForSelector('#phoSheet[data-ph="done"] .pho-card', { timeout: 30000 });
  const L1 = await p.evaluate(() => ({ cards: document.querySelectorAll('#phoSheet .pho-card').length, imgs: [...document.querySelectorAll('#phoSheet img.pho-img')].map((im) => im.closest('.pho-card').getAttribute('data-id')).sort(),
    nm5: document.querySelector('#phoSheet .pho-card[data-id="R05"] .pho-name').textContent, b5: !!document.querySelector('#phoSheet .pho-card[data-id="R05"] b'),
    alt5: (document.querySelector('#phoSheet .pho-card[data-id="R05"] img') || {}).alt, none: document.querySelectorAll('#phoSheet .pho-none').length,
    age: document.querySelector('#phoSheet .pho-card .pho-sub').textContent, dt: [...document.querySelectorAll('#phoSheet .pho-card:first-child dt')].map((x) => x.textContent) }));
  t('7. 全員（在籍16名）のカード・写真のある方だけ img・ほかは「写真なし」', L1.cards === 16 && L1.imgs.join() === 'R01,R02,R05,R10' && L1.none === 12, L1);
  t('7b. 危険な文字の氏名も文字のまま（タグにならない）・読み上げの名前も同じ', L1.nm5 === DANGER && !L1.b5 && L1.alt5 === DANGER + 'さんの写真', L1);
  t('7c. 生年月日と今日時点の年齢・介護度・主治医・病気・既往歴・定期薬・頓服・注意を要する薬剤の欄', /歳）/.test(L1.age) && ['介護度・認定期間', '主治医', '治療中の病気', '既往歴', '定期薬', '頓服・外用等', '注意を要する薬剤'].every((k) => L1.dt.includes(k)), L1);
  const g1 = lastCall('res_photo_get');
  t('7d. 写真は表示する方の番号で1回に読む', g1 && g1.a.p_ids.length === 16);
  if (shots) await p.screenshot({ path: path.join(shots, 'pho-all.png'), fullPage: true });
  /* 検索の打鍵で写真を読み直さない */
  const getsB = store.calls.filter((c) => c.name === 'res_photo_get').length;
  await p.fill('#q', '架空'); await p.waitForTimeout(400); await p.fill('#q', '');  await p.waitForTimeout(400);
  t('7e. 検索の打鍵では写真を読み直さない', store.calls.filter((c) => c.name === 'res_photo_get').length === getsB);
  /* 選んだ方だけ */
  await p.click('#phoBar [data-pm="pick"]');
  await p.waitForSelector('.pho-pick input[data-pk-id]');
  const emptyTx = await p.$eval('#phoSheet', (el) => el.textContent);
  await p.check('.pho-pick input[data-pk-id="R02"]');
  await p.check('.pho-pick input[data-pk-id="R07"]');
  await p.waitForFunction(() => document.querySelectorAll('#phoSheet .pho-card').length === 2 && document.querySelector('#phoSheet[data-ph="done"]'), null, { timeout: 15000 });
  const g2 = lastCall('res_photo_get');
  t('7f. 選んだ方だけにすると、選ぶまでは案内・選んだ2名のカードだけ・その2名の番号だけを読む', /選んでください/.test(emptyTx) && g2.a.p_ids.slice().sort().join() === 'R02,R07', g2 && g2.a);
  if (shots) await p.screenshot({ path: path.join(shots, 'pho-pick.png'), fullPage: true });
  /* 8. 端末に残すのは表示の選びだけ */
  const store8 = await p.evaluate(async () => {
    const all = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); all.push([k, localStorage.getItem(k)]); }
    for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); all.push([k, sessionStorage.getItem(k)]); }
    /* 性能の記録の部品（su-perf.js）は読み込みの時間だけを自分の入れ物（su_perf）に残す。作り終えたかで有る無しが変わり、時々落ちていた（2026-12-18）。
       名前だけで外さず、中身を全部読んで写真（data:image）が無いことを確かめた上で外す。ほかの入れ物は今までどおり1つも許さない */
    const dumpDb = (name) => new Promise((res) => {
      const rq = indexedDB.open(name);
      rq.onerror = () => res(null);
      rq.onsuccess = () => {
        const db = rq.result, names = Array.from(db.objectStoreNames), out = [];
        if (!names.length) { db.close(); res(''); return; }
        const tx = db.transaction(names, 'readonly');
        names.forEach((sn) => { const g = tx.objectStore(sn).getAll(); g.onsuccess = () => out.push(JSON.stringify(g.result)); });
        tx.oncomplete = () => { db.close(); res(out.join('')); };
        tx.onerror = () => { db.close(); res(null); };
      };
    });
    const idb = [];
    for (const d of (indexedDB.databases ? await indexedDB.databases() : [])) {
      if (d.name === 'su_perf') { const body = await dumpDb('su_perf'); if (body !== null && !/data:image/.test(body)) continue; }
      idb.push(d.name);
    }
    return { mode: localStorage.getItem('rmaster_pho_mode'), jpeg: all.filter(([k, v]) => /data:image\/jpeg/.test(String(v))).map(([k]) => k), idb,
      pickKeys: all.filter(([k, v]) => /pho/.test(k)).map(([k, v]) => [k, v]) };
  });
  t('8. 端末に残すのは表示の選び（pick）だけ。写真は localStorage・sessionStorage・IndexedDB に無い', store8.mode === 'pick' && !store8.jpeg.length && !store8.idb.length && store8.pickKeys.length === 1, store8);

  /* 7g. 一覧の表示のまま詳細で写真を外すと、一覧に戻った時に古い写真が残らない */
  await p.click('#phoBar [data-pm="all"]');
  await p.waitForSelector('#phoSheet[data-ph="done"] img.pho-img', { timeout: 15000 });
  await openRes(p, 'R10');
  await p.waitForSelector('#viewBox [data-rph="del"]', { timeout: 15000 });
  await p.click('#viewBox [data-rph="del"]');
  await p.waitForSelector('.sud-dlg[open] .sud-btn.pri', { timeout: 5000 });
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => !document.querySelector('#viewBox .rph-img'), null, { timeout: 15000 });
  await p.evaluate(() => { showScreen('list'); renderRoster(); });
  await p.waitForFunction(() => document.querySelector('#phoSheet[data-ph="done"]') && !document.querySelector('#phoSheet .pho-card[data-id="R10"] img'), null, { timeout: 15000 }).catch(() => {});
  const g7 = await p.evaluate(() => ({ r10: !!document.querySelector('#phoSheet .pho-card[data-id="R10"] img'), r01: !!document.querySelector('#phoSheet .pho-card[data-id="R01"] img') }));
  t('7g. 一覧の表示のまま詳細で写真を外すと、一覧に戻った時に古い写真が残らない（ほかの方の写真は残る）', !g7.r10 && g7.r01, g7);
  /* 7h. 印刷のボタン: 写真と施設情報を待ってから設定の窓。見込み枚数はカードを割らない数え方 */
  await p.click('#phoPrint');
  await p.waitForSelector('#su-print-dialog[open]', { timeout: 10000 });
  const est = await p.$eval('#su-print-dialog .su-pd-est', (el) => el.textContent);
  const real = await p.evaluate(() => { const r = SUPrint.estimate('pho'); return r && r.pages; });
  await p.keyboard.press('Escape');
  t('7h. 印刷のボタンで設定の窓が開き、A4縦・見込み 4 枚（架空の16名・カードを割らない送り方＝実際の紙と同じ枚数）', /A4\s*縦/.test(est) && /見込み 4 枚/.test(est) && real === 4, { est, real });
  /* 7i. 外す答えを遅らせ、届く前に別の方を開いても、一覧へ戻ると外した方の写真は出ず、読み直す */
  await openRes(p, 'R05');
  await p.waitForSelector('#viewBox [data-rph="del"]', { timeout: 15000 });
  store.delay.R05 = 1500;
  await p.click('#viewBox [data-rph="del"]');
  await p.waitForSelector('.sud-dlg[open] .sud-btn.pri', { timeout: 5000 });
  await p.keyboard.press('Enter');
  for (let i = 0; i < 100 && !(lastCall('res_photo_del') && lastCall('res_photo_del').a.p_id === 'R05'); i++) await p.waitForTimeout(30);
  await openRes(p, 'R04');
  await p.waitForTimeout(2000);
  store.delay = {};
  const getsI = store.calls.filter((c) => c.name === 'res_photo_get').length;
  await p.evaluate(() => { showScreen('list'); renderRoster(); });
  await p.waitForFunction(() => document.querySelector('#phoSheet[data-ph="done"] .pho-card'), null, { timeout: 15000 });
  await p.waitForTimeout(300);
  const g7i = await p.evaluate(() => ({ r05: !!document.querySelector('#phoSheet .pho-card[data-id="R05"] img'), r01: !!document.querySelector('#phoSheet .pho-card[data-id="R01"] img') }));
  const reread = store.calls.filter((c) => c.name === 'res_photo_get').slice(getsI).some((c) => (c.a.p_ids || []).includes('R05'));
  t('7i. 外す答えが届く前に別の方を開いても、一覧へ戻ると外した方の写真は出ず、読み直す', !store.rows.R05 && !g7i.r05 && g7i.r01 && reread, { g7i, reread, row: !!store.rows.R05 });

  /* 7j. 薬情の帯が出ている時も、写真の枠へのドラッグは受け取りの印が「なし」にならず、落とすと貼れる */
  await openRes(p, 'R06');
  await p.waitForSelector('#viewBox [data-rph="pick"]', { timeout: 15000 });
  const putsJ = store.calls.filter((c) => c.name === 'res_photo_put').length;
  const pngJ = (await pngOf(p, 120, 160)).toString('base64');
  const dj = await p.evaluate((b64) => {
    window.yjpCan_ = function () { return true; };   /* 管理者・Mac・フォルダの道具がある時の帯を出した状態にする */
    const bar = document.getElementById('yjpBar'); if (bar && !bar.firstChild) bar.innerHTML = '<div class="yjp-test">帯</div>';
    const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const dt = new DataTransfer(); dt.items.add(new File([u8], 'drop.png', { type: 'image/png' }));
    /* 作った DataTransfer は受け取りの印を書き換えられないので、書いた値を順に控えて最後の値を見る（ブラウザは最後の値で落とせるかを決める） */
    const effs = []; Object.defineProperty(dt, 'dropEffect', { get() { return effs.length ? effs[effs.length - 1] : 'none'; }, set(v) { effs.push(v); }, configurable: true });
    const slot = document.querySelector('#viewBox .rph-box .rph-fig') || document.querySelector('#viewBox .rph-box');
    const ov = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt });
    slot.dispatchEvent(ov);
    const eff = dt.dropEffect;
    slot.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    return { eff, bar: !!(bar && bar.firstChild), prevented: ov.defaultPrevented };
  }, pngJ);
  for (let i = 0; i < 200 && store.calls.filter((c) => c.name === 'res_photo_put').length === putsJ; i++) await p.waitForTimeout(50);
  const putJ = lastCall('res_photo_put');
  t('7j. 薬情の帯が出ている時も、写真の枠のドラッグは受け取りの印が copy・落とすと貼れる', dj.bar && dj.eff === 'copy' && dj.prevented && store.calls.filter((c) => c.name === 'res_photo_put').length === putsJ + 1 && putJ.a.p_id === 'R06', { dj, putJ: putJ && putJ.a.p_id });
  await p.waitForFunction(() => { const b = document.querySelector('#viewBox [data-rph="pick"]'); return b && !b.disabled; }, null, { timeout: 15000 });
  await p.evaluate(() => showScreen('list'));

  await p.click('#phoBar [data-pm="pick"]');   /* 9. の読み込み直しは「選んだ方だけ」のまま確かめる */
  /* 9. 読み込み直しても写真つき一覧のまま（選んだ方は残らない＝案内）→ 全員に戻すと全員 */
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('#phoBar', { state: 'visible', timeout: 20000 });
  await p.waitForSelector('.pho-pick', { timeout: 20000 });
  await p.click('#phoBar [data-pm="all"]');
  await p.waitForSelector('#phoSheet[data-ph="done"] .pho-card', { timeout: 30000 });
  t('9. 写真つき一覧のまま読み込み直しても一覧が出る（原則11）', (await p.$$('#phoSheet .pho-card')).length === 16);
  const pr = await p.evaluate(() => { window.print = function () {}; SUPrint.print('pho'); return document.body.classList.contains('pho-on'); });
  await p.emulateMedia({ media: 'print' });
  const pr9 = await p.evaluate(() => ({ bar: getComputedStyle(document.getElementById('phoBar')).display, tabs: getComputedStyle(document.getElementById('viewTabs')).display,
    brk: getComputedStyle(document.querySelector('#phoSheet .pho-card')).breakInside, head: (document.querySelector('#phoSheet [data-su-print-head]') || {}).textContent || '' }));
  await p.emulateMedia({ media: 'screen' });
  t('9b. 紙では帯とタブが消え、カードはページをまたがない・見出しに施設名と印刷日の印', pr && pr9.bar === 'none' && pr9.tabs === 'none' && pr9.brk === 'avoid' && /\d/.test(pr9.head), pr9);
  t('9c. 画面のエラーなし', !errs.length, errs);
  await ctx.close();

  /* 10. 現場の端末・ログインしていない端末 */
  const before = store.calls.length;
  const f = await open({ role: 'field' });
  await f.p.waitForTimeout(2500);
  await f.p.evaluate(() => { try { openResident('R01'); } catch (e) { /* 現場では開けない */ } });
  await f.p.waitForTimeout(1000);
  t('10. 現場の端末では写真の関数を1本も呼ばない', store.calls.length === before);
  await f.ctx.close();
  const nl = await open({ login: false });
  await nl.p.waitForFunction(() => window.roster && roster.length > 0, null, { timeout: 20000 }).catch(() => {});
  await nl.p.evaluate(() => { try { openResident('R01'); } catch (e) { /* 開けない時もある */ } });
  await nl.p.waitForTimeout(2000);
  const nlSlot = await nl.p.$('#viewBox .rph-box');
  t('10b. ログインしていない端末では写真の関数を呼ばず、写真の枠も出さない', store.calls.length === before && !nlSlot);
  await nl.ctx.close();

  /* 7k. 病名・定期薬を取れなかった時は、本文も「取得しています…」のまま止めず、取れなかった旨と取り直しの案内を出す */
  gasFail.full = true;
  const ff = await open({ view: 'pho' });
  /* 取得が終わるまで（取りに行った後に fullLoading が下りるまで）待つ。名簿が届く前の一瞬は fullEnsure が「在籍者が居ません」で
     止まって本文にも「最新に取り直す」が出て、名簿が届くと取り直す（resident-photo.js の listRender）。その一瞬を拾うと
     「取得しています… 0 / 16名」を読んでしまうので、取りに行った印（fullGen が 1 以上）が付いて読み終えた後だけを見る */
  await ff.p.waitForFunction(() => window.fullGen > 0 && !window.fullLoading && /最新に取り直す/.test((document.getElementById('phoSheet') || {}).textContent || ''), null, { timeout: 45000 }).catch(() => {});
  const ffTx = await ff.p.evaluate(() => ({ sheet: (document.getElementById('phoSheet') || {}).textContent || '', bar: (document.getElementById('phoStatus') || {}).textContent || '' }));
  t('7k. 病名・定期薬を取れなかった時は、本文にも取れなかった旨と取り直しの案内（帯と食い違わない）', /取得できませんでした/.test(ffTx.sheet) && /最新に取り直す/.test(ffTx.sheet) && !/取得しています/.test(ffTx.sheet) && /取得できませんでした/.test(ffTx.bar), ffTx);
  await ff.ctx.close();
  gasFail.full = false;

  /* 5b. 一覧で関数が無い時は写真なしのまま一覧を出し、帯で知らせる */
  store.nofunc = true;
  const nf = await open({ view: 'pho' });
  await nf.p.waitForSelector('#phoSheet[data-ph="nofunc"] .pho-card', { timeout: 30000 }).catch(async (e) => {
    console.log('    （診断）', await nf.p.evaluate(() => ({ view: curView, ph: (document.getElementById('phoSheet') || {}).outerHTML ? document.getElementById('phoSheet').getAttribute('data-ph') : null, st: (document.getElementById('phoStatus') || {}).textContent, box: document.getElementById('rosterBox').textContent.slice(0, 200) })));
    throw e;
  });
  const nfTx = await nf.p.$eval('#phoStatus', (el) => el.textContent);
  t('5b. 一覧で関数が無い時は写真なしのまま一覧を出し、帯で知らせる', /準備待ち/.test(nfTx) && (await nf.p.$$('#phoSheet .pho-card')).length === 16 && !(await nf.p.$('#phoSheet img')), nfTx);
  await nf.ctx.close();
  store.nofunc = false;

  /* 11. ?view=pho&id=番号 で、その方のカードの位置で開く */
  const fc = await open({ q: '?view=pho&id=R12' });
  await fc.p.waitForSelector('#phoSheet .pho-card.pho-focus', { timeout: 30000 }).catch(() => {});
  await fc.p.waitForTimeout(400);
  const f11 = await fc.p.evaluate(() => {
    const on = Array.from(document.querySelectorAll('#phoSheet .pho-card.pho-focus')).map((c) => c.getAttribute('data-id'));
    const c = document.querySelector('#phoSheet .pho-card[data-id="R12"]');
    const hdr = document.querySelector('.hdr'); const hb = hdr ? hdr.getBoundingClientRect().bottom : 0;
    const top = c ? c.getBoundingClientRect().top : -1;
    const store = [];
    for (const S of [localStorage, sessionStorage]) for (let i = 0; i < S.length; i++) { const v = String(S.getItem(S.key(i))); if (/"name"/.test(v)) continue; store.push(S.key(i) + '=' + v); }   /* 名簿の控え（氏名つきの一覧・もとから在る）は除く */
    return { on, top, hb, y: window.scrollY, act: document.activeElement === c, url: location.search, list: document.getElementById('sc-list').classList.contains('on'),
      kept: store.filter((x) => /R12/.test(x)), outline: c ? getComputedStyle(c).outlineStyle : '' };
  });
  t('11. ?view=pho&id=R12 で、その方のカードだけを目立たせ、見出しのすぐ下の位置で開く（焦点もそのカード）',
    f11.on.length === 1 && f11.on[0] === 'R12' && f11.y > 0 && f11.top >= f11.hb - 1 && f11.top < f11.hb + 80 && f11.act && f11.outline === 'solid', f11);
  t('11b. 番号は URL から外れ、端末に残らない・詳細画面は開かない', f11.url === '?view=pho' && !f11.kept.length && f11.list, f11);
  await fc.p.emulateMedia({ media: 'print' });
  const pOut = await fc.p.$eval('#phoSheet .pho-card[data-id="R12"]', (c) => getComputedStyle(c).outlineStyle);
  await fc.p.emulateMedia({ media: 'screen' });
  t('11c. 目立たせる枠は紙に出さない', pOut === 'none', pOut);
  /* 職員がタブを選び直した後に、遅れて描き直しても動かさない */
  t('11d. 画面のエラーなし', !fc.errs.length, fc.errs);
  await fc.ctx.close();
  for (const [q, nm] of [['?view=pho&id=ZZ99', '知らない番号'], ['?view=pho&id=a%20b', '形の違う番号'], ['?view=pho&id=' + encodeURIComponent('<b>'), '危険な文字']]) {
    const u = await open({ q });
    await u.p.waitForSelector('#phoSheet[data-ph="done"] .pho-card', { timeout: 30000 }).catch(() => {});
    await u.p.waitForTimeout(400);
    const r = await u.p.evaluate(() => ({ n: document.querySelectorAll('#phoSheet .pho-card').length, on: document.querySelectorAll('.pho-focus').length, y: window.scrollY, url: location.search }));
    t('11e. ' + nm + 'は一覧の先頭のまま（目立たせない・URL から外す）', r.n === 16 && r.on === 0 && r.y === 0 && r.url === '?view=pho' && !u.errs.length, Object.assign(r, { errs: u.errs }));
    await u.ctx.close();
  }
  const before11 = store.calls.length;
  const ff11 = await open({ role: 'field', q: '?view=pho&id=R12' });
  await ff11.p.waitForTimeout(2500);
  const r11 = await ff11.p.evaluate(() => ({ on: document.querySelectorAll('.pho-focus').length, cards: document.querySelectorAll('.pho-card').length }));
  t('11f. 現場の端末では何もしない（カードも写真の関数も無し）', r11.on === 0 && r11.cards === 0 && store.calls.length === before11, r11);
  await ff11.ctx.close();
  /* 読み取りが届く前に職員が別のタブを選んだら、届いた後に一覧へ戻っても動かさない */
  const sw = await open({ q: '?view=pho&id=R12' });
  await sw.p.evaluate(() => setView('std'));
  await sw.p.waitForTimeout(1500);
  await sw.p.evaluate(() => setView('pho'));
  await sw.p.waitForSelector('#phoSheet[data-ph="done"] .pho-card', { timeout: 30000 }).catch(() => {});
  await sw.p.waitForTimeout(400);
  const rs = await sw.p.evaluate(() => ({ on: document.querySelectorAll('.pho-focus').length }));
  t('11g. タブを選び直した後は、その方のカードへ送らない', rs.on === 0, rs);
  await sw.ctx.close();
  /* 11i. 数字の番号（本番の利用者No と同じ形）でも、その方のカードの位置で開く。view の無い ?id= の口に取られて詳細画面が開かない */
  const nm = await open({ q: '?view=pho&id=912', numId: true });
  await nm.p.waitForSelector('#phoSheet .pho-card.pho-focus', { timeout: 30000 }).catch(() => {});
  await nm.p.waitForTimeout(400);
  const rn = await nm.p.evaluate(() => ({ on: Array.from(document.querySelectorAll('.pho-focus')).map((c) => c.getAttribute('data-id')), y: window.scrollY, url: location.search,
    list: document.getElementById('sc-list').classList.contains('on'), view: curView }));
  t('11i. 数字の番号（架空 912）でもその方のカードの位置で開き、詳細画面は開かない・URL から外れる', rn.on.length === 1 && rn.on[0] === '912' && rn.y > 0 && rn.list && rn.view === 'pho' && rn.url === '?view=pho' && !nm.errs.length, Object.assign(rn, { errs: nm.errs }));
  await nm.ctx.close();
  /* 11h. 「選んだ方だけ」の表示の端末でも、その方のカードが出てその位置で開く。表示の選びは pick のまま・選んだ番号は端末に残らない */
  const pk = await open({ q: '?view=pho&id=R12', pick: true });
  await pk.p.waitForSelector('#phoSheet .pho-card.pho-focus', { timeout: 30000 }).catch(() => {});
  await pk.p.waitForTimeout(400);
  const rp = await pk.p.evaluate(() => ({ cards: Array.from(document.querySelectorAll('#phoSheet .pho-card')).map((c) => c.getAttribute('data-id')),
    on: Array.from(document.querySelectorAll('.pho-focus')).map((c) => c.getAttribute('data-id')),
    box: !!(document.querySelector('.pho-pick input[data-pk-id="R12"]') || {}).checked, n: (document.querySelector('.pho-pick-n') || {}).textContent,
    mode: localStorage.getItem('rmaster_pho_mode'), kept: Object.keys(sessionStorage).concat(Object.keys(localStorage)).filter((k) => /R12/.test(k + (/"name"/.test(String(localStorage.getItem(k) || sessionStorage.getItem(k))) ? '' : String(localStorage.getItem(k) || sessionStorage.getItem(k))))) }));
  t('11h. 「選んだ方だけ」の表示でも、その方を選んだ方に足してカードの位置で開く（選びは端末に残さない）',
    rp.cards.length === 1 && rp.cards[0] === 'R12' && rp.on[0] === 'R12' && rp.box && /1名/.test(rp.n) && rp.mode === 'pick' && !rp.kept.length && !pk.errs.length, Object.assign(rp, { errs: pk.errs }));
  await pk.ctx.close();

  /* ── 12. 同意の記録（0169） ── */
  store.consentOn = true; store.rows = {}; store.consent = {};
  const c12 = await open({});
  await c12.p.waitForFunction(() => window.roster && roster.length > 0, null, { timeout: 20000 });
  await openRes(c12.p, 'R02');
  await c12.p.waitForFunction(() => /同意の記録なし/.test((document.querySelector('#viewBox .rph-box') || {}).textContent || ''), null, { timeout: 15000 });
  const s12 = await c12.p.evaluate(() => ({ pick: !!document.querySelector('#viewBox .rph-box [data-rph="pick"]'), cs: !!document.querySelector('#viewBox .rph-box [data-rph="cs"]'),
    hint: /先に同意ありを記録/.test(document.querySelector('#viewBox .rph-box').textContent) }));
  t('12a. 同意の記録が無い方は「同意の記録なし」・貼るボタンが無く、先に記録するよう出る', !s12.pick && s12.cs && s12.hint, s12);
  await c12.p.click('#viewBox .rph-box [data-rph="cs"]');
  await c12.p.waitForSelector('#viewBox .rph-cform select[data-rcf="agreed"]', { timeout: 5000 });
  const f12 = await c12.p.evaluate(() => ({ on: document.querySelector('.rph-cform [data-rcf="on"]').value, legend: document.querySelector('.rph-cform legend').textContent,
    labels: Array.from(document.querySelectorAll('.rph-cform label')).length, note: /本人確認だけ/.test(document.querySelector('.rph-cform').textContent),
    ag: document.querySelector('.rph-cform [data-rcf="agreed"]').value }));
  t('12b. 記録の欄: 日付は今日・4つの欄にラベル・利用目的と期限の説明がある・同意は（選ぶ）から始まる', f12.on === '2026-11-07' && f12.labels === 4 && f12.note && f12.ag === '', f12);
  if (shots) await c12.p.screenshot({ path: path.join(shots, 'res-photo-consent.png'), fullPage: false });
  const cpN = store.calls.filter((c) => c.name === 'res_photo_consent_put').length;
  await c12.p.click('.rph-cform [data-rph="csave"]');
  await c12.p.waitForTimeout(300);
  t('12b2. 同意のあり・なしを選ばずに「記録する」を押しても送らず、選び直すよう出る',
    store.calls.filter((c) => c.name === 'res_photo_consent_put').length === cpN && /同意のあり・なし/.test(await slotText(c12.p)));
  await c12.p.selectOption('.rph-cform [data-rcf="agreed"]', 'yes');
  await c12.p.selectOption('.rph-cform [data-rcf="by"]', 'guardian');
  await c12.p.selectOption('.rph-cform [data-rcf="doc"]', 'contract');
  await c12.p.click('.rph-cform [data-rph="csave"]');
  await c12.p.waitForSelector('#viewBox .rph-box [data-rph="pick"]', { timeout: 10000 });
  const cp = lastCall('res_photo_consent_put');
  t('12c. 「記録する」で有無・日付・同意した方・書面を版なしで送り、貼るボタンが出る',
    cp && cp.a.p_id === 'R02' && cp.a.p_agreed === true && cp.a.p_on === '2026-11-07' && cp.a.p_by === 'guardian' && cp.a.p_doc === 'contract' && cp.a.p_rev === null
    && /同意あり（2026\/11\/7・後見人・入居契約書）/.test(await slotText(c12.p)), cp && cp.a);
  await c12.p.setInputFiles('#viewBox .rph-file', { name: 'a.png', mimeType: 'image/png', buffer: await pngOf(c12.p, 300, 400) });
  await c12.p.waitForSelector('#viewBox .rph-box img.rph-img', { timeout: 15000 });
  t('12d. 同意ありの後は貼れる', !!store.rows.R02);
  await c12.p.click('#viewBox .rph-box [data-rph="cs"]');
  await c12.p.waitForSelector('.rph-cform select[data-rcf="agreed"]');
  await c12.p.selectOption('.rph-cform [data-rcf="agreed"]', 'no');
  await c12.p.click('.rph-cform [data-rph="csave"]');
  await c12.p.waitForSelector('.sud-dlg[open] .sud-btn', { timeout: 5000 });
  const dlg12 = await c12.p.$eval('.sud-dlg[open] .sud-msg', (el) => el.textContent);
  await c12.p.keyboard.press('Escape');   /* 窓は開いた直後の押下を受けない（時計を止めた試験）のでキーで答える */
  await c12.p.waitForFunction(() => !document.querySelector('.sud-dlg[open]'), null, { timeout: 5000 }).catch(() => {});
  const kept = !!store.rows.R02 && (await c12.p.$('#viewBox .rph-box img.rph-img')) !== null;
  t('12e. 同意なしは確かめの窓を出し、キャンセルなら何も送らない（写真は残る）', /写真も消えます/.test(dlg12) && kept && store.consent.R02.agreed === true, { dlg12, kept });
  async function okDialog(p) { await p.waitForSelector('.sud-dlg[open] .sud-btn.pri', { timeout: 5000 }); await p.keyboard.press('Enter'); }
  await c12.p.click('.rph-cform [data-rph="csave"]');
  await okDialog(c12.p);
  await c12.p.waitForFunction(() => /同意なし/.test((document.querySelector('#viewBox .rph-box') || {}).textContent || '') && !document.querySelector('#viewBox .rph-box img.rph-img'), null, { timeout: 10000 }).catch(() => {});
  t('12f. OK で同意なしを送ると写真も消え、貼るボタンが無くなる', !store.rows.R02 && store.consent.R02.agreed === false && !(await c12.p.$('#viewBox .rph-box [data-rph="pick"]')) && !c12.errs.length, { errs: c12.errs, txt: await slotText(c12.p) });
  // 施設情報の控え（su_facility_json_v1）は公開の施設情報で、加算の要件の文（説明と同意）を含むので数えない（ce6bf97 の後・2026-12-12）
  const keys12 = await c12.p.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter((k) => k !== 'su_facility_json_v1').map((k) => k + '=' + (localStorage.getItem(k) || sessionStorage.getItem(k) || '')).filter((x) => /guardian|contract|consent|agreed|同意/.test(x)));
  t('12g. 同意の記録は端末に残らない', keys12.length === 0, keys12);
  const off12 = await c12.p.evaluate(() => { const b = document.getElementById('phoRetain'); return b ? b.hidden : null; });
  await c12.ctx.close();

  /* ── 13. 消す期限を過ぎた写真（管理者だけ） ── */
  store.rows = { R03: { photo: HEAD + 'AAAA', rev: 3 }, R04: { photo: HEAD + 'BBBB', rev: 4 }, R06: { photo: HEAD + 'CCCC', rev: 6 }, X99: { photo: HEAD + 'DDDD', rev: 9 }, R07: { photo: HEAD + 'EEEE', rev: 7 } };
  store.consent = { R03: { agreed: true, on: '2026-01-01', by: 'family', doc: 'form', rev: 1 }, R04: { agreed: true, on: '2026-01-01', by: 'family', doc: 'form', rev: 1 },
    R07: { agreed: true, on: '2026-01-01', by: 'self', doc: 'form', rev: 1 } };
  const ofc = await open({ view: 'pho' });
  await ofc.p.waitForSelector('#phoSheet[data-ph="done"]', { timeout: 30000 }).catch(() => {});
  const hid = await ofc.p.evaluate(() => { const b = document.getElementById('phoRetain'); return b ? b.hidden : null; });
  t('13a. 事務所のログインでは帯の「🗑 消す期限を過ぎた写真」が出ない', hid === true && off12 !== false, { hid });
  await ofc.ctx.close();
  const ad = await open({ view: 'pho', admin: true, outs: { R03: '2026-07-01', R04: '2026-10-01' } });
  await ad.p.waitForSelector('#phoSheet[data-ph="done"]', { timeout: 30000 }).catch(() => {});
  await ad.p.waitForFunction(() => { const b = document.getElementById('phoRetain'); return b && !b.hidden; }, null, { timeout: 15000 }).catch(() => {});
  await ad.p.click('#phoRetain');
  await ad.p.waitForSelector('.pho-ret-t', { timeout: 15000 }).catch(() => {});
  const r13 = await ad.p.evaluate(() => Array.from(document.querySelectorAll('.pho-ret-t tbody tr')).map((tr) => ({ id: tr.querySelector('input').getAttribute('data-ret-id'), on: tr.querySelector('input').checked, why: tr.children[3].textContent })));
  const byId13 = Object.fromEntries(r13.map((x) => [x.id, x]));
  t('13b. 退去日から 90 日を過ぎた方・名簿に居ない方は選ばれて出る・同意の記録の無い方は選ばれずに出る・期限の前と在籍で同意ありの方は出ない',
    byId13.R03 && byId13.R03.on && /期限を過ぎた/.test(byId13.R03.why) && byId13.X99 && byId13.X99.on && byId13.R06 && !byId13.R06.on && !byId13.R04 && !byId13.R07 && r13.length === 3, r13);
  const ix = store.calls.filter((c) => c.name === 'res_photo_index');
  t('13c. 一覧は写真の中身の来ない口（res_photo_index）で読み、写真は読み直さない', ix.length >= 1 && ix.every((c) => c.admin), ix.length);
  const delB = store.calls.filter((c) => c.name === 'res_photo_del').length;
  await ad.p.click('.pho-ret [data-ret="del"]');
  await ad.p.waitForSelector('.sud-dlg[open] .sud-btn', { timeout: 5000 });
  await ad.p.keyboard.press('Escape');
  await ad.p.waitForFunction(() => !document.querySelector('.sud-dlg[open]'), null, { timeout: 5000 }).catch(() => {});
  t('13d. 確かめの窓のキャンセルでは何も消さない', store.calls.filter((c) => c.name === 'res_photo_del').length === delB && !!store.rows.R03);
  const ixD = store.calls.filter((c) => c.name === 'res_photo_index').length;
  await ad.p.click('.pho-ret [data-ret="del"]');
  await okDialog(ad.p);
  await ad.p.waitForFunction(() => /2 枚を消しました/.test((document.querySelector('.pho-ret') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
  const dels = store.calls.filter((c) => c.name === 'res_photo_del').slice(delB).map((c) => c.a.p_id + ':' + c.a.p_rev).sort();
  t('13e. OK の後に選んだ2枚だけを版つきで消し、件数を知らせる（同意の記録の無い方は残る）', dels.join() === 'R03:3,X99:9' && !store.rows.R03 && !store.rows.X99 && !!store.rows.R06 && !!store.rows.R04 && !ad.errs.length, { dels, errs: ad.errs });
  await ad.p.emulateMedia({ media: 'print' });
  const pr13 = await ad.p.evaluate(() => { const b = document.querySelector('.pho-ret'); return b ? getComputedStyle(b).display : 'none'; });
  await ad.p.emulateMedia({ media: 'screen' });
  t('13f. 一覧は紙に出ない', pr13 === 'none', pr13);
  if (shots) { await ad.p.screenshot({ path: path.join(shots, 'res-photo-retain.png'), fullPage: false }); }
  /* 名簿を取り直せない時は、前に読めた名簿があっても判定しない（何日も前の名簿で在籍の方を「名簿に居ない」と取り違えない・反証レビュー 2026-12-06） */
  /* 消した後、画面は名簿を取り直してから目録を読み直す（rLoad）。その読み直しが届いてから数え始める（13g の数え始めの後に届くと、時々 13g に混ざって落ちていた・2026-12-18） */
  for (let w = 0; w < 100 && store.calls.filter((c) => c.name === 'res_photo_index').length <= ixD; w++) await new Promise((r) => setTimeout(r, 100));
  await ad.p.waitForFunction(() => { const b = document.querySelector('.pho-ret'); return b && !/読み込んでいます|確かめています/.test(b.textContent || '') && !!b.querySelector('[data-ret="again"]:not([disabled])'); }, null, { timeout: 10000 }).catch(() => {});
  gasFail.roster = true;
  const ixB = store.calls.filter((c) => c.name === 'res_photo_index').length;
  await ad.p.click('.pho-ret [data-ret="again"]');
  await ad.p.waitForFunction(() => /名簿を取り直せなかった/.test((document.querySelector('.pho-ret') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
  const nr = await ad.p.evaluate(() => ({ msg: /名簿を取り直せなかった/.test((document.querySelector('.pho-ret') || {}).textContent || ''), boxes: document.querySelectorAll('.pho-ret input[data-ret-id]').length, del: !!document.querySelector('.pho-ret [data-ret="del"]') }));
  t('13g. 名簿を取り直せない時は一覧を出さず（消すボタンも無い）、写真の目録も読まない', nr.msg && nr.boxes === 0 && !nr.del && store.calls.filter((c) => c.name === 'res_photo_index').length === ixB, nr);
  gasFail.roster = false;
  await ad.ctx.close();

  /* 退去日は取り直した名簿の値で判定し、古い控え（getBulk）の値を使わない・消す直前に名簿を取り直して対象でなくなった方は消さない（審査 2026-12-06） */
  store.rows = { R08: { photo: HEAD + 'FFFF', rev: 8 }, R09: { photo: HEAD + 'GGGG', rev: 9 } };
  store.consent = { R08: { agreed: true, on: '2026-01-01', by: 'family', doc: 'form', rev: 1 }, R09: { agreed: true, on: '2026-01-01', by: 'family', doc: 'form', rev: 1 } };
  rosterOnly.R08 = '2026-11-20';   /* 控えは 2026-07-01（期限を過ぎた）・名簿は直した後の 2026-11-20（期限の前） */
  const a2 = await open({ view: 'pho', admin: true, outs: { R08: '2026-07-01', R09: '2026-07-01' } });
  await a2.p.waitForSelector('#phoSheet[data-ph="done"]', { timeout: 30000 }).catch(() => {});
  await a2.p.waitForFunction(() => { const b = document.getElementById('phoRetain'); return b && !b.hidden; }, null, { timeout: 15000 }).catch(() => {});
  await a2.p.evaluate(() => { if (typeof bkEnsure === 'function') return bkEnsure(true); return null; }).catch(() => {});
  await a2.p.click('#phoRetain');
  await a2.p.waitForSelector('.pho-ret-t, .pho-ret-msg', { timeout: 15000 }).catch(() => {});
  await a2.p.waitForFunction(() => !/読み込んでいます/.test((document.querySelector('.pho-ret') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const r13h = await a2.p.evaluate(() => Array.from(document.querySelectorAll('.pho-ret input[data-ret-id]')).map((x) => x.getAttribute('data-ret-id')));
  t('13h. 退去日は取り直した名簿の値で判定する（控えに古い退去日が残っていても期限の前の方は出ない）', r13h.join() === 'R09', r13h);
  delete rosterOnly.R08;
  await a2.p.click('.pho-ret [data-ret="again"]');
  await a2.p.waitForFunction(() => document.querySelectorAll('.pho-ret input[data-ret-id]').length === 2, null, { timeout: 15000 }).catch(() => {});
  rosterOnly.R08 = '2026-11-20';   /* 一覧を出した後に、ほかの端末で退去日を直した */
  const d2B = store.calls.filter((c) => c.name === 'res_photo_del').length;
  await a2.p.click('.pho-ret [data-ret="del"]');
  await okDialog(a2.p);
  const closeOff = await a2.p.evaluate(() => { const b = document.querySelector('.pho-ret [data-ret="close"]'); return !!(b && b.disabled); });
  await a2.p.waitForFunction(() => /枚を消しました/.test((document.querySelector('.pho-ret') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const d2 = store.calls.filter((c) => c.name === 'res_photo_del').slice(d2B).map((c) => c.a.p_id);
  const m2 = await a2.p.evaluate(() => (document.querySelector('.pho-ret') || {}).textContent || '');
  t('13i. 消す直前に名簿を取り直し、対象でなくなった方は消さずに数を知らせる（対象のままの方だけ消す）', d2.join() === 'R09' && !!store.rows.R08 && /対象でなくなった 1 枚/.test(m2), { d2, m2: m2.slice(0, 200) });
  t('13j. 消している間は「閉じる」を押せない', closeOff === true, closeOff);
  delete rosterOnly.R08;
  await a2.ctx.close();

  /* 同意の記録を読めない時も、写真のある方は「写真を外す」ができ、同意を読み直せる（審査 2026-12-06） */
  store.rows = { R02: { photo: HEAD + 'HHHH', rev: 2 } }; store.consent = {}; store.consentFail = true;
  const c3 = await open({});
  await c3.p.waitForFunction(() => window.roster && roster.length > 0, null, { timeout: 20000 });
  await openRes(c3.p, 'R02');
  await c3.p.waitForFunction(() => /同意の記録を読めませんでした/.test((document.querySelector('#viewBox .rph-box') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const s3 = await c3.p.evaluate(() => ({ del: !!document.querySelector('#viewBox .rph-box [data-rph="del"]'), retry: !!document.querySelector('#viewBox .rph-box [data-rph="csretry"]'), pick: !!document.querySelector('#viewBox .rph-box [data-rph="pick"]') }));
  t('13k. 同意を読めない時: 「写真を外す」と「同意の記録をもう一度読む」が出て、貼る・変えるは出ない', s3.del && s3.retry && !s3.pick, s3);
  store.consentFail = false; store.consent = { R02: { agreed: true, on: '2026-01-01', by: 'self', doc: 'contract', rev: 1 } };
  await c3.p.click('#viewBox .rph-box [data-rph="csretry"]');
  await c3.p.waitForSelector('#viewBox .rph-box [data-rph="pick"]', { timeout: 10000 }).catch(() => {});
  t('13l. 「もう一度読む」で同意を読み直し、同意ありなら写真を変えられる', !!(await c3.p.$('#viewBox .rph-box [data-rph="pick"]')) && !c3.errs.length, c3.errs);
  store.rows = {}; store.consent = {};
  await c3.ctx.close();
  store.consentOn = false;
} catch (e) {
  fail++; console.log('  ✗ 例外: ' + (e && e.stack || e));
} finally {
  await browser.close();
  await srv.close();
}
console.log(`\n合格 ${pass} ／ 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
