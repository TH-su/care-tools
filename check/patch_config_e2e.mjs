/* check/patch_config_e2e.mjs — 貼り薬カレンダーの薬の名前と貼る場所を施設情報（facility-profile.json の patchCalendar）で差し替える
 * （代表者の決定 2026-11-13）を、本物の画面で通して確かめる。通信は全部偽物・架空の値だけ。
 *
 *   node check/patch_config_e2e.mjs
 *
 * 守ること:
 *   1. 書いていない施設（見本）は今のまま（背中の写真の図・8箇所・元の文）
 *   2. 6か所・2か所・8か所（独自の名前）で、選ぶ欄・順番図・ますの図・文が場所の数に合い、画面と紙（A4縦1ページ）が崩れない
 *   3. 薬の名前だけ書いた時は背中の写真の図と8箇所のまま、名前だけ替わる
 *   4. 10か所（保存が 1〜8 しか持てない）・崩れた値は丸ごと捨てて既定
 *   5. 端末の控えが無く、読み終えてから届いた時も作り直す。保存してある番号が場所の数を超える時は未設定として知らせる
 *   6. 施設情報が読めない時は刷らずに知らせる（印刷の画面を開かない）
 *   8. 名簿から選んだ方の道でも、場所の数を超える番号は使わず、作り直しても選んだ方のまま
 *   9. 端末の控えに場所があり、届いた施設情報から外れていた時は、元の文と背中の写真の図に戻る
 *   7. 外からの文字は文字のまま出す（タグとして読まない）
 *  11. kinds を書いた施設では入居者ごとに種類を選べ、保存して開き直しても同じ種類で出る・印刷の確かめに薬の名前（代表者の決定 2026-11-17）
 *  12. 選びの行と設定が食い違う方・施設情報に無い種類の方は既定に倒さず警告
 *  13. 書いていない施設は欄も帯も作らない・崩れた kinds と名簿の番号の重なりは帯で知らせて欄を出さない
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';

const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const sample = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const withPc = (pc) => { const p = JSON.parse(JSON.stringify(sample)); if (pc !== undefined) p.patchCalendar = pc; return p; };
const sites = (n, pre) => Array.from({ length: n }, (_, i) => ({ name: (pre || '場所') + (i + 1), short: (pre || '所') + (i + 1) }));
const NOW = new Date('2026-01-14T10:00:00+09:00');

const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

/* fp: 配る施設情報（null＝404・関数なら要求のたびに呼ぶ）。delay: 施設情報を返すまで待つミリ秒。storage: 開く前に端末へ入れる値 */
async function open(fp, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route('**/su-backend.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: {} }) }));
  await ctx.route('**/facility-profile.json*', async (r) => {
    if (opts.delay) await new Promise((ok) => setTimeout(ok, typeof opts.delay === 'function' ? opts.delay() : opts.delay));
    const body = typeof fp === 'function' ? fp() : fp;
    if (body === null) return r.fulfill({ status: 404, body: 'no' });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  /* 既定はその月の中に開始日を置いた手入力の設定（ますに図が出る）。storage を渡した時はそれだけ */
  const st = Object.assign({ su_device_role: 'office' }, opts.storage === undefined ? { apc2_start: '2026-01-05', apc2_no: '3', apc2_prev: '2' } : opts.storage);
  /* 既定はログインしている事務所PC（設定した人をログインのアカウントで残す・2026-12-08 本人指示）。opts.login === false でログインしていない端末 */
  if (opts.login !== false) {
    await ctx.addInitScript((ms) => {
      localStorage.setItem('sb-check-auth-token', '{}');
      window.SUAuth = { check: () => new Promise((ok) => setTimeout(() => ok({ status: 'ok', email: 'staff01@example.com', label: '職員甲', role: 'office' }), ms)) };
    }, opts.loginDelay || 0);
  }
  await ctx.addInitScript((s) => {
    for (const k of Object.keys(s)) localStorage.setItem(k, s[k]);
    window.__printed = 0; window.__alerts = [];
    window.print = function () { window.__printed++; };
    window.alert = function (m) { window.__alerts.push(String(m)); };
    window.confirm = function () { return true; };
  }, st);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(NOW);
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message)));
  await p.goto(srv.url + '/patch-calendar.html', { waitUntil: 'load' });
  await p.waitForTimeout(opts.wait || 600);
  return { p, ctx, errs };
}
async function look(p) {
  return p.evaluate(() => {
    const q = (s) => document.querySelector(s), qa = (s) => Array.from(document.querySelectorAll(s));
    const sheet = q('#sheet'), ttl = q('.sh-ttl');
    const cells = qa('#weeks .cell');
    const figOut = cells.filter((c) => { const f = c.querySelector('.fig-svg'); if (!f) return false; const a = c.getBoundingClientRect(), b = f.getBoundingClientRect(); return b.left < a.left - 0.5 || b.right > a.right + 0.5 || b.top < a.top - 0.5 || b.bottom > a.bottom + 0.5; }).length;
    const lbOut = qa('#weeks .cell .lb').filter((l) => l.scrollWidth > l.clientWidth + 1).length;
    const guide = q('#guide svg');
    return {
      sub: q('#pcSub').textContent, drugHtml: q('#pcDrug').innerHTML, drug: q('#pcDrug').textContent,
      cap: q('#pcCap').textContent, use: q('#pcLnUse').textContent, back: q('#pcLnBack').textContent,
      viewHidden: q('#pcLnView').hidden, viewShown: getComputedStyle(q('#pcLnView')).display !== 'none',
      noOpts: qa('#no option').map((o) => o.textContent), pvOpts: qa('#pv option').length,
      guideImg: !!(guide && guide.querySelector('image')), guideRects: guide ? guide.querySelectorAll('rect').length : -1,
      guideTexts: guide ? Array.from(guide.querySelectorAll('text')).map((x) => x.textContent) : [],
      cellImgs: qa('#weeks .cell .fig-svg image').length, cellFigs: qa('#weeks .cell .fig-svg').length,
      labels: qa('#weeks .cell .lb').map((l) => l.textContent),
      sheetOver: sheet.scrollHeight > sheet.clientHeight + 1, ttlOver: ttl.scrollWidth > ttl.clientWidth + 1,
      figOut, lbOut, hint: q('#sthint').textContent, docOverX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
}
async function pdfPages(p) {
  await p.emulateMedia({ media: 'print' });
  const buf = await p.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  await p.emulateMedia({ media: 'screen' });
  return (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
}

try {
  /* 1. 書いていない施設 */
  const base = await open(sample);
  const B = await look(base.p);
  t('見本（書いていない）: 背中の写真の図のまま・8箇所', B.guideImg && B.noOpts.length === 8 && B.cellImgs > 0 && B.cellImgs === B.cellFigs, B);
  t('見本: 見出しと注意書きは元の文（® の上付きも残る）', B.sub === 'アリドネパッチの貼付部位（背中8箇所ローテーション）' && /アリドネ<sup>®<\/sup>パッチ／背中8箇所/.test(B.drugHtml)
    && B.cap === '背中（貼る順番）' && /1→2→…→8/.test(B.use) && /8日後です（間隔7日）/.test(B.back) && B.viewShown, B);
  t('見本: 紙は A4 縦1ページ', (await pdfPages(base.p)) === 1);
  t('見本: 画面の例外 0', base.errs.length === 0, base.errs);
  await base.ctx.close();

  /* 2. 6か所・2か所・8か所（独自）＋薬の名前 */
  for (const [n, drug] of [[6, '架空テープ'], [2, '架空の長い名前の貼り薬テープ二十字です'.slice(0, 20)], [8, '架空パッチ']]) {
    for (const width of [1280, 390]) {
      const o = await open(withPc({ drug, sites: sites(n) }), { width });
      const L = await look(o.p);
      const tag = n + 'か所・幅' + width;
      t(tag + ': 選ぶ欄が場所の数（前日は＋なし）', L.noOpts.length === n && L.pvOpts === n + 1 && L.noOpts[0] === '1番（場所1）', L.noOpts);
      t(tag + ': 順番図は写真でなく番号の枠と名前', !L.guideImg && L.guideRects === n && L.guideTexts.indexOf('所1') >= 0 && L.guideTexts.indexOf(String(n)) >= 0, L);
      t(tag + ': ますの図も写真を使わない・名前は場所の短い名前', L.cellImgs === 0 && L.cellFigs > 0 && L.labels.every((x) => /^所\d+$/.test(x) || /番をはがす$/.test(x)), L.labels.slice(0, 5));
      t(tag + ': 文が場所の数と薬の名前に合う', L.sub === drug + 'の貼付部位（' + n + '箇所ローテーション）' && L.drug === drug + '／' + n + '箇所' && L.cap === '貼る場所（貼る順番）'
        && L.use.indexOf(drug + 'は 1日1回1枚。') === 0 && L.use.indexOf(n === 2 ? '1→2 の順' : '1→2→…→' + n) > 0 && L.back.indexOf(n + '日後です（間隔' + (n - 1) + '日）') > 0 && L.viewHidden && !L.viewShown, L);
      t(tag + ': 紙の中ではみ出さない（用紙・見出しの行・ますの図・ますの名前）', !L.sheetOver && !L.ttlOver && L.figOut === 0 && L.lbOut === 0, L);
      if (width === 1280) t(tag + ': 紙は A4 縦1ページ', (await pdfPages(o.p)) === 1);
      t(tag + ': 画面の例外 0', o.errs.length === 0, o.errs);
      await o.ctx.close();
    }
  }

  /* 3. 薬の名前だけ */
  {
    const o = await open(withPc({ drug: '架空テープ' }));
    const L = await look(o.p);
    t('薬の名前だけ: 背中の写真の図と8箇所のまま', L.guideImg && L.noOpts.length === 8 && L.cellImgs === L.cellFigs && L.cap === '背中（貼る順番）' && L.viewShown, L);
    t('薬の名前だけ: 名前だけ替わる', L.sub === '架空テープの貼付部位（背中8箇所ローテーション）' && L.drug === '架空テープ／背中8箇所' && L.use.indexOf('架空テープは 1日1回1枚。') === 0 && /8日後です（間隔7日）/.test(L.back), L);
    t('薬の名前だけ: 紙は A4 縦1ページ', (await pdfPages(o.p)) === 1);
    await o.ctx.close();
  }

  /* 4. 10か所・崩れた値は既定 */
  const bads = [
    ['10か所', { drug: '架空テープ', sites: sites(10) }],
    ['1か所', { sites: sites(1) }],
    ['同じ名前が2つ', { sites: [{ name: '左' }, { name: '左' }] }],
    ['名前が長すぎる（13字）', { sites: [{ name: 'あいうえおかきくけこさしす' }, { name: '右' }] }],
    ['短い名前が無く名前が7字', { sites: [{ name: 'あいうえおかき' }, { name: '右' }] }],
    ['薬の名前が数', { drug: 12 }],
    ['薬の名前にタグ', { drug: '<b>架空</b>' }],
    ['sites が文字', { sites: '左,右' }],
    ['空の塊', {}],
    ['配列', [1, 2]],
  ];
  for (const [nm, pc] of bads) {
    const o = await open(withPc(pc));
    const L = await look(o.p);
    t('崩れた値は既定（' + nm + '）', L.guideImg && L.noOpts.length === 8 && L.sub === B.sub && L.drugHtml === B.drugHtml && L.use === B.use && L.back === B.back && L.viewShown && o.errs.length === 0, { L, errs: o.errs });
    await o.ctx.close();
  }

  /* 5. 控えが無く後から届く・保存してある番号が場所の数を超える */
  {
    const o = await open(withPc({ drug: '架空テープ', sites: sites(6) }), { delay: 700, wait: 150,
      storage: { apc2_start: '2026-01-05', apc2_no: '7', apc2_prev: '0' } });
    const L0 = await look(o.p);
    await o.p.waitForTimeout(1200);
    const L1 = await look(o.p);
    t('届く前は既定（控えが無い）・届いたら6か所に作り直す', L0.noOpts.length === 8 && L1.noOpts.length === 6 && !L1.guideImg && L1.guideRects === 6, { a: L0.noOpts.length, b: L1.noOpts.length });
    t('保存してある7番は6か所では使わず、未設定として知らせる', /初期値です/.test(L1.hint) && /5番（場所5）/.test(L1.hint), L1.hint);
    await o.ctx.close();
  }
  {
    /* 番号が場所の数の中なら、そのまま使う */
    const o = await open(withPc({ sites: sites(6) }), { storage: { apc2_start: '2026-01-05', apc2_no: '4', apc2_prev: '3' } });
    const L = await look(o.p);
    t('保存してある4番は6か所でもそのまま使う（確定のまま）', !/初期値です/.test(L.hint) && /4番（場所4）/.test(L.hint), L.hint);
    await o.ctx.close();
  }
  {
    /* 4か所: 既定の開始番号5・前日2 は範囲外なので 1番・なし */
    const o = await open(withPc({ sites: sites(4) }), { storage: {} });
    const L = await look(o.p);
    t('4か所で設定が無い時は 1番から（既定の5番は使わない）', /1番（場所1）/.test(L.hint) && o.errs.length === 0, L.hint);
    await o.ctx.close();
  }

  /* 10. 施設情報が読めず控えも無い時は帯で知らせる（保存は止めない）・読めた時は出さない */
  {
    const o = await open(null, { wait: 800, storage: {} });
    const band = await o.p.evaluate(() => { const b = document.getElementById('pcFacBand'); return { hidden: b.hidden, shown: getComputedStyle(b).display !== 'none', tx: b.textContent }; });
    t('読めない・控えなし: 帯を出す', !band.hidden && band.shown && band.tx === '施設情報が読めないため、既定の貼る場所で表示しています。', band);
    await o.p.selectOption('#no', '4');
    const saved = await o.p.evaluate(() => localStorage.getItem('apc2_no'));
    t('読めない・控えなし: 保存は止めない（貼る場所を変えると端末に残る）', saved === '4', saved);
    await o.p.emulateMedia({ media: 'print' });
    const pr = await o.p.evaluate(() => getComputedStyle(document.getElementById('pcFacBand')).display);
    t('帯は紙に出さない', pr === 'none', pr);
    await o.ctx.close();
    const ok = await open(sample);
    const h = await ok.p.evaluate(() => document.getElementById('pcFacBand').hidden);
    t('読めた施設（見本）では帯を出さない', h === true);
    await ok.ctx.close();
    let cur = sample;
    const c2 = await open(() => cur);
    cur = null;
    await c2.p.reload({ waitUntil: 'load' });
    await c2.p.waitForTimeout(800);
    const h2 = await c2.p.evaluate(() => document.getElementById('pcFacBand').hidden);
    t('控えがあれば、届かなくても帯を出さない（控えで読めている）', h2 === true);
    await c2.ctx.close();
  }

  /* 6. 施設情報が読めない時は刷らない・読めれば刷る */
  {
    const o = await open(null, { wait: 300 });
    await o.p.click('#print');
    await o.p.waitForTimeout(3600);
    const r = await o.p.evaluate(() => ({ printed: window.__printed, alerts: window.__alerts }));
    t('施設情報が読めない時は印刷の画面を開かず知らせる', r.printed === 0 && r.alerts.length === 1 && /施設情報が読めません/.test(r.alerts[0]), r);
    await o.ctx.close();
  }
  {
    const o = await open(withPc({ sites: sites(6) }));
    await o.p.click('#print');
    await o.p.waitForTimeout(200);
    const r = await o.p.evaluate(() => ({ printed: window.__printed, alerts: window.__alerts }));
    t('読めている時はその場で印刷の画面を開く（今までどおり）', r.printed === 1 && r.alerts.length === 0, r);
    await o.ctx.close();
  }
  {
    /* 控えが無く、押した時にまだ届いていない → 届くのを待って、作り直してから刷る */
    const o = await open(withPc({ drug: '架空テープ', sites: sites(6) }), { delay: 1200, wait: 150 });
    await o.p.click('#print');
    await o.p.waitForTimeout(1800);
    const r = await o.p.evaluate(() => ({ printed: window.__printed, n: document.querySelectorAll('#no option').length }));
    t('押した時に届いていなければ待ち、6か所に作り直してから1回だけ刷る', r.printed === 1 && r.n === 6, r);
    await o.ctx.close();
  }

  /* 8. 名簿から選んだ方（架空の2名）。1人目は7番・2人目は4番を保存してある。控えが無く、施設情報（6か所）は後から届く */
  {
    const roster = JSON.stringify({ residents: [{ masterId: 'X1', name: '架空 一郎', room: '101', kana: 'かくう', active: true },
      { masterId: 'X2', name: '架空 二郎', room: '102', kana: 'かくう', active: true }] });
    const at = '2026-01-10T01:00:00.000Z';
    const res = JSON.stringify({ v: 1, r: { X1: { start: '2026-01-05', no: 7, prev: 0, by: '事務所PC', at }, X2: { start: '2026-01-05', no: 4, prev: 3, by: '事務所PC', at } } });
    const o = await open(withPc({ drug: '架空テープ', sites: sites(6) }), { delay: 900, wait: 150, storage: { su_residents_common: roster, apc2_res: res } });
    await o.p.selectOption('#rs', 'X2');
    const L0 = await look(o.p);
    await o.p.waitForTimeout(1400);
    const L1 = await look(o.p);
    const rs1 = await o.p.$eval('#rs', (e) => e.value);
    t('名簿から選んだ方: 届く前は既定で4番・届いて作り直しても選んだ方のまま4番（確定のまま）',
      L0.noOpts.length === 8 && /4番（右・2段目）/.test(L0.hint) && rs1 === 'X2' && L1.noOpts.length === 6 && /4番（場所4）/.test(L1.hint) && !/まだ設定されていません|初期値/.test(L1.hint), { h0: L0.hint, h1: L1.hint, rs1 });
    await o.p.selectOption('#rs', 'X1');
    const L2 = await look(o.p);
    t('名簿から選んだ方: 保存してある7番は6か所では使わず、未設定として知らせる', /この方の開始日と場所はまだ設定されていません/.test(L2.hint) && /1番（場所1）/.test(L2.hint), L2.hint);
    const kept = await o.p.evaluate(() => JSON.parse(localStorage.getItem('apc2_res')).r.X1.no);
    t('名簿から選んだ方: 開いただけでは保存してある7番を書き換えない', kept === 7, kept);
    t('名簿から選んだ方: 画面の例外 0', o.errs.length === 0, o.errs);
    await o.ctx.close();
  }

  /* 9. 端末の控えに6か所があり、届いた施設情報から外れていた（見本に戻した）時は元に戻る */
  {
    let cur = withPc({ drug: '架空テープ', sites: sites(6) }), slow = 0;
    const o = await open(() => cur, { delay: () => slow });
    const A = await look(o.p);
    cur = sample; slow = 900;
    await o.p.reload({ waitUntil: 'load' });
    await o.p.waitForTimeout(150);
    const L0 = await look(o.p);
    await o.p.waitForTimeout(1400);
    const L1 = await look(o.p);
    t('控えの6か所で最初から描く（届く前）', A.noOpts.length === 6 && L0.noOpts.length === 6 && !L0.guideImg, { a: A.noOpts.length, b: L0.noOpts.length });
    t('届いた施設情報に無ければ、見本と同じ文・背中の写真の図・8箇所に戻る',
      L1.guideImg && L1.noOpts.length === 8 && L1.cellImgs === L1.cellFigs && L1.sub === B.sub && L1.drugHtml === B.drugHtml && L1.cap === B.cap && L1.use === B.use && L1.back === B.back && L1.viewShown && !L1.viewHidden, L1);
    t('戻した後も画面の例外 0', o.errs.length === 0, o.errs);
    await o.ctx.close();
  }

  /* 11〜13. 入居者ごとの種類（代表者の決定 2026-11-17・PC-02 案A）。架空の2名・架空の薬の名前 */
  const KINDS = { kinds: [{ no: 2, drug: '架空テープ', sites: sites(6) }] };
  const roster2 = (ids) => JSON.stringify({ residents: ids.map((id, i) => ({ masterId: id, name: '架空 ' + ['一郎', '二郎', '三郎'][i], room: String(101 + i), kana: 'かくう', active: true })) });
  const at0 = '2026-01-10T01:00:00.000Z';
  const kindLook = (p) => p.evaluate(() => {
    const k = document.getElementById('pcKind'), row = document.getElementById('pcKindRow'), rsRow = document.getElementById('rs').closest('.row');
    const band = document.getElementById('pcKindBand');
    return { has: !!k, val: k ? k.value : null, opts: k ? Array.from(k.options).map((o) => o.textContent) : [], below: !!(row && rsRow && rsRow.nextElementSibling === row),
      band: band ? band.textContent : null, bandShown: band ? getComputedStyle(band).display !== 'none' : false };
  });
  {
    /* 11. 種類を選んで保存し、開き直しても同じ種類で出る・印刷の確かめに薬の名前 */
    const res = JSON.stringify({ v: 1, r: { X1: { start: '2026-01-05', no: 4, prev: 3, by: '事務所PC', at: at0 } } });
    const o = await open(withPc(KINDS), { storage: { su_residents_common: roster2(['X1']), apc2_res: res } });
    await o.p.selectOption('#rs', 'X1');
    const K0 = await kindLook(o.p), L0 = await look(o.p);
    t('種類: kinds を書いた施設では、入居者を選ぶ欄のすぐ下に種類を選ぶ欄を出す（既定は1番）',
      K0.has && K0.below && K0.val === '1' && K0.opts.indexOf('アリドネパッチ（背中8箇所）') >= 0 && K0.opts.indexOf('架空テープ（6箇所）') >= 0 && L0.noOpts.length === 8 && /4番（右・2段目）/.test(L0.hint), { K0, h: L0.hint });
    await o.p.selectOption('#pcKind', '2');
    const L1 = await look(o.p);
    t('種類: 別の種類を選ぶと場所・図・文がその種類になり、入れ直すまで警告（仮の値）',
      L1.noOpts.length === 6 && !L1.guideImg && L1.drug === '架空テープ／6箇所' && /貼り薬の種類を替えました/.test(L1.hint), { h: L1.hint, d: L1.drug });
    await o.p.evaluate(() => { const st = document.getElementById('st'); st.value = '2026-01-05'; st.dispatchEvent(new Event('change', { bubbles: true })); });
    await o.p.selectOption('#no', '3');
    const r1 = await o.p.evaluate(() => JSON.parse(localStorage.getItem('apc2_res')).r);
    t('種類: 保存すると別の種類の行と選びの行（種類の番号・開始日と場所の指紋）を書き、既定の行は残す',
      r1['X1:pkr'] && r1['X1:pkr'].no === 3 && r1['X1:pk'] && r1['X1:pk'].no === 2 && r1['X1:pk'].start === '2026-01-05' && r1['X1:pk'].prev === 3 && r1.X1.no === 4
      && r1['X1:pkb'] && r1['X1:pkb'].no === 4 && r1['X1:pkb'].start === '2026-01-05', r1);
    const saved = await o.p.evaluate(() => localStorage.getItem('apc2_res'));
    t('種類: 画面の例外 0（選んで保存）', o.errs.length === 0, o.errs);
    await o.ctx.close();
    /* 開き直す（保存した控えを入れた新しい端末の画面で開く。open の初めの値は読み込み直すたびに入れ直されるため） */
    const o2 = await open(withPc(KINDS), { storage: { su_residents_common: roster2(['X1']), apc2_res: saved } });
    await o2.p.selectOption('#rs', 'X1');
    const K2 = await kindLook(o2.p), L2 = await look(o2.p);
    t('種類: 開き直して選ぶと同じ種類・同じ設定で出る（警告なし）', K2.val === '2' && L2.noOpts.length === 6 && /3番（場所3）/.test(L2.hint) && !/⚠/.test(L2.hint), { K2, h: L2.hint });
    await o2.p.evaluate(() => { window.__conf = ''; window.confirm = (m) => { window.__conf = String(m); return true; }; });
    await o2.p.click('#print');
    await o2.p.waitForTimeout(300);
    const pr = await o2.p.evaluate(() => ({ c: window.__conf, n: window.__printed }));
    t('種類: 印刷の確かめに薬の名前を出し、刷る', /架空テープ（6箇所）/.test(pr.c) && pr.n === 1, pr);
    t('種類: 紙は A4 縦1ページ・はみ出さない', (await pdfPages(o2.p)) === 1 && !L2.sheetOver && !L2.ttlOver && L2.figOut === 0 && L2.lbOut === 0);
    t('種類: 画面の例外 0（開き直し）', o2.errs.length === 0, o2.errs);
    await o2.ctx.close();
  }
  {
    /* 12. 選びの行と設定が食い違う方・施設情報に無い種類の方は既定に倒さず警告 */
    const res = JSON.stringify({ v: 1, r: {
      X1: { start: '2026-01-05', no: 4, prev: 3, by: '事務所PC', at: at0 },
      'X1:pkr': { start: '2026-01-06', no: 3, prev: 0, by: '事務所PC', at: at0 }, 'X1:pk': { start: '2026-01-05', no: 2, prev: 3, by: '事務所PC', at: at0 },
      X2: { start: '2026-01-05', no: 4, prev: 3, by: '事務所PC', at: at0 }, 'X2:pk': { start: '2026-01-05', no: 5, prev: 3, by: '事務所PC', at: at0 } } });
    const o = await open(withPc(KINDS), { storage: { su_residents_common: roster2(['X1', 'X2']), apc2_res: res } });
    await o.p.selectOption('#rs', 'X1');
    const K1 = await kindLook(o.p), L1 = await look(o.p);
    t('種類: 指紋が合わない方は2番の場所で仮の値＋警告（既定の行の4番に倒さない）・選ぶ欄は「選び直してください」', K1.val === '0' && L1.noOpts.length === 6 && /食い違っています/.test(L1.hint) && /1番（場所1）/.test(L1.hint), { K1, h: L1.hint });
    await o.p.selectOption('#rs', 'X2');
    const K2 = await kindLook(o.p), L2 = await look(o.p);
    t('種類: 施設情報に無い種類の方は仮の値＋警告・選ぶ欄は「選び直してください」', K2.val === '0' && /施設情報にありません/.test(L2.hint) && !/4番（右・2段目）/.test(L2.hint), { K2, h: L2.hint });
    const kept = await o.p.evaluate(() => JSON.parse(localStorage.getItem('apc2_res')).r);
    t('種類: 開いただけでは控えを書き換えない', kept['X1:pkr'].start === '2026-01-06' && kept['X2:pk'].no === 5 && kept.X1.no === 4);
    /* 差分の審査 2026-11-17: 種類を選ばずに日付・場所を入れても保存しない（無い種類の方を黙って1番で確定しない） */
    await o.p.evaluate(() => { const st = document.getElementById('st'); st.value = '2026-01-07'; st.dispatchEvent(new Event('change', { bubbles: true })); });
    await o.p.selectOption('#no', '2');
    const kept2 = await o.p.evaluate(() => localStorage.getItem('apc2_res'));
    const L3 = await look(o.p);
    t('種類: 無い種類の方は、種類を選ばずに入れても保存せず警告のまま', kept2 === res && /施設情報にありません/.test(L3.hint) && /選び直してから/.test(L3.hint), L3.hint);
    t('種類: 画面の例外 0（食い違い・無い種類）', o.errs.length === 0, o.errs);
    await o.ctx.close();
  }
  {
    /* 13. 書いていない施設は欄も帯も作らない・崩れた kinds と名簿の番号の重なりは帯で知らせて欄を出さない */
    const s0 = await open(sample, { storage: { su_residents_common: roster2(['X1']) } });
    const K0 = await kindLook(s0.p);
    t('種類: 書いていない施設（見本）は種類の欄も帯も作らない（今の画面のまま）', !K0.has && K0.band === null, K0);
    await s0.ctx.close();
    const bad = await open(withPc({ drug: '架空ゲル', kinds: [{ no: 1, drug: '架空テープ' }] }));
    const K1 = await kindLook(bad.p), L1 = await look(bad.p);
    t('種類: kinds が崩れていれば欄を出さず帯で知らせる・既定の種類（drug）はそのまま使う',
      !K1.has && /書き方が崩れているため、種類を選べません/.test(K1.band || '') && K1.bandShown && L1.drug === '架空ゲル／背中8箇所', { K1, d: L1.drug });
    await bad.p.emulateMedia({ media: 'print' });
    const pb = await bad.p.evaluate(() => getComputedStyle(document.getElementById('pcKindBand')).display);
    t('種類: 帯は紙に出さない', pb === 'none', pb);
    await bad.ctx.close();
    const stop = await open(withPc(KINDS), { storage: { su_residents_common: roster2(['X1', 'Y:pk']) } });
    const K2 = await kindLook(stop.p);
    t('種類: 名簿に :pk で終わる番号の方がいれば種類の機能を止め、帯で知らせる', !K2.has && /種類を選ぶ機能を止めています/.test(K2.band || ''), K2);
    t('種類: 画面の例外 0（書いていない・崩れた・止めた）', s0.errs.length === 0 && bad.errs.length === 0 && stop.errs.length === 0, [s0.errs, bad.errs, stop.errs]);
    await stop.ctx.close();
  }

  /* 7. 外からの文字は文字のまま */
  {
    const o = await open(withPc({ drug: '架空"&テープ', sites: [{ name: '左&右"1', short: '左&1' }, { name: '右\'2' }] }));
    const L = await look(o.p);
    t('記号の入った名前は文字のまま出る（タグとして読まない）', L.drug === '架空"&テープ／2箇所' && L.noOpts[0] === '1番（左&右"1）' && L.guideTexts.indexOf('左&1') >= 0 && !/<b>|<script/.test(L.drugHtml.replace(/<sup>®<\/sup>/, '')), L);
    await o.ctx.close();
  }

  /* 8. ログインしていない端末では設定（貼る印）を付けられない・記録者はログインのアカウント（2026-12-08 本人指示） */
  {
    const res = JSON.stringify({ v: 1, r: { X1: { start: '2026-01-05', no: 4, prev: 3, by: '職員甲（staff01）', at: '2026-01-05T09:00:00.000Z' } } });
    const o = await open(sample, { login: false, storage: { apc2_start: '2026-01-05', apc2_no: '3', apc2_prev: '2', su_residents_common: roster2(['X1']), apc2_res: res } });
    const before = await o.p.evaluate(() => JSON.stringify(['apc2_start', 'apc2_no', 'apc2_prev', 'apc2_setby', 'apc2_res', 'apc2_mkind', 'apc2_m2', 'apc2_res_moved'].map((k) => localStorage.getItem(k))));
    const dis = await o.p.evaluate(() => ['#st', '#no', '#pv'].map((s) => document.querySelector(s).disabled));
    const hint = await o.p.textContent('#sthint');
    t('ログインなし: 開始日・場所・前日の欄が止まる', dis.every(Boolean), dis);
    t('ログインなし: 帯で「ログインしてから入れてください」と知らせる', /ログインしてから入れてください/.test(hint), hint);
    /* 止めた欄を外から動かしても（念のため）端末に書かない・入居者を選んでも書かない */
    await o.p.evaluate(() => { const n = document.querySelector('#no'); n.disabled = false; n.value = '6'; n.dispatchEvent(new Event('change')); });
    await o.p.selectOption('#rs', 'X1');
    await o.p.evaluate(() => { const n = document.querySelector('#no'); n.disabled = false; n.value = '7'; n.dispatchEvent(new Event('change')); });
    const after = await o.p.evaluate(() => JSON.stringify(['apc2_start', 'apc2_no', 'apc2_prev', 'apc2_setby', 'apc2_res', 'apc2_mkind', 'apc2_m2', 'apc2_res_moved'].map((k) => localStorage.getItem(k))));
    t('ログインなし: 手入力も入居者ごとの設定も書かない', before === after, [before, after]);
    t('ログインなし: 表示は保存してある値のまま（入居者 X1 は4番）', (await o.p.inputValue('#no')) === '4');
    t('ログインなし: 印刷はできる（読むのは今までどおり）', !(await o.p.evaluate(() => document.querySelector('#print').disabled)));
    t('ログインなし: 画面の例外 0', o.errs.length === 0, o.errs);
    await o.ctx.close();

    const g = await open(sample, { storage: { apc2_start: '2026-01-05', apc2_no: '3', apc2_prev: '2' } });
    t('ログインあり: 欄は使える', !(await g.p.evaluate(() => document.querySelector('#no').disabled)));
    await g.p.selectOption('#no', '5');
    const sb = await g.p.evaluate(() => JSON.parse(localStorage.getItem('apc2_setby') || 'null'));
    t('ログインあり: 書いて、記録者はログインのアカウントの名前（端末の用途ではない）', (await g.p.evaluate(() => localStorage.getItem('apc2_no'))) === '5' && sb && sb.by === '職員甲（staff01）', sb);
    await g.ctx.close();

    /* 確かめている途中 → ログインあり（確かめが1.5秒かかる）・開いたままログアウト */
    const w = await open(sample, { loginDelay: 1500, wait: 200, storage: { apc2_start: '2026-01-05', apc2_no: '3', apc2_prev: '2' } });
    const h0 = await w.p.textContent('#sthint'), d0 = await w.p.evaluate(() => document.querySelector('#no').disabled);
    t('確かめている途中は欄を止め「確かめています」と出す', d0 && /確かめています/.test(h0), h0);
    await w.p.waitForTimeout(1800);
    t('確かめ終わったら欄が使える・帯は消える', !(await w.p.evaluate(() => document.querySelector('#no').disabled)) && !/ログイン/.test(await w.p.textContent('#sthint')));
    await w.p.evaluate(() => { localStorage.removeItem('sb-check-auth-token'); window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' })); });
    await w.p.waitForTimeout(200);
    const k0 = await w.p.evaluate(() => localStorage.getItem('apc2_no'));
    await w.p.evaluate(() => { const n = document.querySelector('#no'); n.disabled = false; n.value = '6'; n.dispatchEvent(new Event('change')); });
    t('開いたままログアウトしたら欄が止まり、書かない', (await w.p.evaluate(() => document.querySelector('#no').disabled)) && (await w.p.evaluate(() => localStorage.getItem('apc2_no'))) === k0 && /ログインしてから入れてください/.test(await w.p.textContent('#sthint')));
    t('途中の場面: 画面の例外 0', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
} finally {
  await browser.close();
  srv.close();
}
console.log(`\n${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
