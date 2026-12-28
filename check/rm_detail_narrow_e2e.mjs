/* check/rm_detail_narrow_e2e.mjs — 入居者マスタの詳細と編集の画面が、幅の狭いスマホで横にはみ出さない事を通す（本人指示 2026-12-28）。
 *
 *   node check/rm_detail_narrow_e2e.mjs [--shots <置き場所>]
 *
 * 通信は全部横取りし、外へは出ない。入居者は check/fixtures/resident-master.mjs の架空の16名で、R01 だけ全部の欄を架空の値で埋める（長い文・履歴・写真の同意つき）。
 * 確かめること:
 *   A. 320・340・360・375・390px: 詳細（ふつうの方・全部の欄が埋まった方・写真の同意を記録する欄）と編集で、横はみ出し0・枠の右での切れ0・リンクは高さ44px 以上
 *   B. 字200%（320・375px）: 画面の横はみ出し0
 *   C. 641px: 狭い幅の直しが1つも効いていない（折り返し方・段の幅が前のまま）
 *   D. 生年月日の下の和暦が、隣の欄に出ない・ほかの字に重ならない（明治〜令和・長い日付）。入り切る幅（900・1280px）は1行のまま・紙の決まりは前のまま
 *   E. 基本情報の段（代表者の決定 2026-12-28 案A）: 490px 以下は19項目を同じ順番で6段に並べ、値の3行以上の折り返し・字の重なり・欄の外へのはみ出し0。字200%・字の幅が少し広い書体・印刷しない帯・退去・長い氏名・空の欄でも同じ。491px 以上と紙は、目印があっても無くても同じ
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? process.argv[si + 1] : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const L = '架空の長い記載です。見本の文を続けて入れて、折り返しと欄の幅を確かめます。', PLAIN = 'R04', FULL = 'R01';
const texts = Object.fromEntries(['careHints', 'preAdmission', 'postDischarge', 'psychHistory', 'sideEffects', 'pastHistory', 'disclosure', 'medsNotes', 'commNotes', 'formNote', 'foodPref', 'lifePrefs', 'lifeHistory', 'values', 'complaint', 'wishSelf', 'wishFamily', 'goal', 'acp', 'strengths', 'currentDiseases', 'problemBehavior', 'mealNote'].map((k) => [k, L]));
const full = { ...fx.respond({ action: 'getResident', id: FULL }).record, ...texts, hospitalized: true, preferredName: 'みほんさん', infections: '架空の感染症', medicalCare: '架空の処置（見本）', mealForm: '一口大', thickener: '中間', welfare: true,
  phone: '000-0000-9999', insuredNo: '0000000001', insurer: '架空県見本市', certDate: '2025-01-01', medicalInsurance: '後期高齢者', disabilityCert: '架空1級', guardianship: '後見（見本 後見一）', adl: 'B2', dementia: 'Ⅲa',
  careLevelHistory: [{ value: '要介護2', certStart: '2023-01-01', certEnd: '2024-12-31', changedAt: '2025-01-02', note: '架空の備考', changedBy: '見本 記録一' }, { value: '要支援1', changedAt: '2022-01-02' }],
  welfareEquip: '架空福祉用具センター見本支店', welfareEquipStaff: '見本 用具一', welfareEquipTel: '000-0000-0401', serviceManager: '見本 責任一', prevCareOffice: '前の架空居宅介護支援事業所', prevCareManager: '見本 前一',
  diseases: Array.from({ length: 7 }, (_, i) => ({ name: '架空の病名見本' + (i + 1), onset: '201' + i + '年10月', hospital: 'みほん内科循環器クリニック' })), denture: '上下総義歯', dementiaType: '架空型', cogScore: 'HDS-R 12/30', commMethod: '筆談・身振り',
  hospital: 'みほん内科循環器クリニック', doctor: '見本 医師一', hospitalTel: '000-0000-0501', hospitalFax: '000-0000-0502', emergencyHospital: '架空総合病院', emergencyHospitalTel: '000-0000-0601', pharmacy: 'かくう調剤薬局見本店', pharmacyTel: '000-0000-0701', pharmacyFax: '000-0000-0702', bloodType: 'AB', vaccinations: '2025-11-01 架空ワクチン',
  medsRegular: '架空錠A 5mg 1錠 朝食後\n架空徐放錠みほんロングネームCR錠12.5mg 1錠 就寝前', medsPrn: '架空頓服錠 1錠 痛い時', highRiskMeds: '架空の注意薬', medsPastLog: [{ date: '2025-12-01', text: '架空抗菌錠 5日分' }],
  medsHistory: [{ at: '2026-01-05T10:00:00+09:00', via: '入居者マスタ', add: ['架空錠A 5mg 1錠 朝食後'], chg: [{ from: '見本カプセルY 50mg 1カプセル 夕食後', to: '見本カプセルY 100mg 2カプセル 朝夕食後' }], del: ['見本錠Z 1錠'], prev: ['見本錠Z 1錠'] }],
  bfSaved: true, moveAid: { wheelchair: true, walker: true, note: '架空' }, excreteWay: { diaper: true, pwc: true }, bpsd: { note: L }, night: { sleepMed: true, note: L }, nightSleepMed: '架空眠剤', commLevel: '配慮が必要', dementiaExists: '有', bedriddenRank: 'B2', shortMemory: '問題あり', decisionAbility: '見守り等が必要', communicateAbility: 'いくらか困難', medExists: '有', medContent: '薬局へ確認してください', infoConsent: true,
  supportLog: [{ date: '2026-01-05', text: L }, { date: '2024-01-05', text: L }], medicalSupportLog: [{ date: '2026-01-06', text: '【受診前】\n架空錠A\n' + L }] };
const wt = { residents: [{ id: 'w1', masterId: FULL, name: '' }], records: [['2025-07', 58], ['2025-10', 56], ['2025-12', 55], ['2026-01', 51.4]].map(([m, w], i) => ({ id: 'k' + i, residentId: 'w1', yearMonth: m, measuredOn: m + '-05', weight: w, recordedAt: m + '-05T01:00:00.000Z' })) };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

async function open(w, h, id, zoom, birth, over) {
  const phone = w <= 640, errs = [];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  await ctx.route('**/*', async (route) => {
    const u = route.request().url(), json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(v) });
    if (u.startsWith(srv.url) || /^(data|blob):/.test(u)) return route.continue();
    if (u.startsWith('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/')) {
      let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
      const v = b.action === 'getResident' && String(b.id) === FULL ? { ok: true, record: full } : fx.respond(b);
      return json(v && v.record ? { ...v, record: { ...v.record, ...(birth ? { birthDate: birth } : {}), ...over } } : v);
    }
    if (u.includes('.supabase.co/')) {
      if (route.request().method() !== 'OPTIONS' && /res_photo_consent_get/.test(u)) return json({ ok: true, rows: [{ id: FULL, agreed: true, on: '2026-01-05', by: 'family', doc: 'form', rev: 1, at: '2026-01-05T00:00:00Z' }] });
      return fx.routes[0].handle(route);
    }
    return route.abort();
  });
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, { ...fx.storage, wtmgr_v1: JSON.stringify(wt) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 200)));
  p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.clock.setFixedTime(new Date('2026-01-14T10:00:00+09:00'));
  await p.goto(srv.url + '/resident-master.html');
  await p.waitForFunction(() => document.querySelectorAll('#rosterBox .rrow').length === 16, null, { timeout: 20000 });
  await p.evaluate((z) => { const b = document.querySelector('.sui-band'), x = b && [...b.querySelectorAll('button')].pop(); if (x) x.click(); if (z) document.documentElement.style.fontSize = '200%'; }, zoom);
  await p.click('#rosterBox .rrow[data-id="' + id + '"]');
  /* 顔写真の枠が出てから測る（写真の右の欄が一番狭い）。たたんだ欄と詳しい記録は全部開く */
  await p.waitForFunction(() => document.querySelector('#viewBox .sheet') && document.querySelector('#viewBox .glance.rph-on'), null, { timeout: 20000 });
  await p.evaluate(() => { document.querySelector('[data-vall="open"]').click(); document.querySelectorAll('#viewBox details').forEach((d) => { d.open = true; }); });
  await p.waitForTimeout(400);
  return { ctx, p, errs };
}
/* 画面の幅を超えた分（over）・画面の外に出た要素（out）・枠（はみ出しを隠す箱・ひと目カード）の右で切れた要素（cut）。中だけ横に送る箱の中は数えない */
const measure = (p, root, w) => p.evaluate(([root, w]) => {
  const out = [], cut = [], low = [], nm = (e) => (e.id || e.className || e.tagName) + '「' + (e.textContent || '').trim().slice(0, 14) + '」';
  for (const e of document.querySelectorAll(root + ' *')) {
    if (!e.getClientRects().length) continue;
    const r = e.getBoundingClientRect(); let box = null;
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll') { box = 'scroll'; break; } if (o !== 'visible' || a.matches('.glance')) { box = a; break; } }
    if (box === 'scroll') continue;
    if (r.right > w + .6 || r.left < -.6) out.push(nm(e) + ' ' + Math.round(r.right));
    if (box && r.right > box.getBoundingClientRect().right + .6) cut.push(nm(e) + ' ' + Math.round(r.right - box.getBoundingClientRect().right));
    if (e.matches('.rlink') && r.height < 44) low.push(nm(e) + ' ' + r.height);
  }
  return { over: Math.max(document.documentElement.scrollWidth, innerWidth) - w, out: out.slice(0, 5), cut: cut.slice(0, 5), low };
}, [root, w]);
const clean = (m) => m.over <= 0 && !m.out.length && !m.cut.length && !m.low.length;
const consent = async (p) => { await p.waitForSelector('[data-rph="cs"]'); await p.evaluate(() => document.querySelector('[data-rph="cs"]').click()); await p.waitForSelector('.rph-cf'); };
const edit = async (p) => { await p.evaluate(() => document.querySelector('#editBtn').click()); await p.waitForSelector('#sc-edit #saveBtn'); await p.evaluate(() => document.querySelectorAll('#sc-edit details').forEach((d) => { d.open = true; })); await p.waitForTimeout(300); };

try {
  console.log('■ A 詳細と編集');
  for (const [w, h] of [[320, 568], [340, 640], [360, 740], [375, 667], [390, 844]]) for (const id of [PLAIN, FULL]) {
    const { ctx, p, errs } = await open(w, h, id), at = w + 'px ' + (id === FULL ? '全部の欄が埋まった方' : 'ふつうの方');
    let m = await measure(p, '#sc-view', w); t(at + ': 詳細で横はみ出し0・切れ0・リンク44px 以上', clean(m), m);
    if (SHOTS && w === 320 && id === FULL) await p.screenshot({ path: path.join(SHOTS, 'rm-detail-320.png'), fullPage: true });
    if (id === FULL) { await consent(p); m = await measure(p, '#sc-view', w); t(at + ': 写真の同意を記録する欄を開いても同じ', clean(m), m); }
    await edit(p); m = await measure(p, '#sc-edit', w); t(at + ': 編集で横はみ出し0・切れ0', clean(m), m);
    if (id === FULL) t(at + ': 編集に介護度の変更履歴が2段出ている（測った物が空でない）', await p.locator('#careHistList .fam-row').count() === 2);
    if (id === FULL) { const d = await p.$$eval('#careHistList input[type=date]', (l) => l.map((e) => Math.round(e.getBoundingClientRect().width))); t(at + ': 介護度の変更履歴の日付の欄は、年月日とカレンダーの印が隠れない幅（138px 以上）', d.length === 8 && d.every((x) => x >= 138), d); }
    t(at + ': 画面のエラー・CSP の違反 0', !errs.length, errs);
    await ctx.close();
  }
  console.log('■ B 字200%');
  for (const [w, h] of [[320, 568], [375, 667]]) {
    const { ctx, p } = await open(w, h, FULL, 1), o = [];
    o.push((await measure(p, '#sc-view', w)).over); await consent(p); o.push((await measure(p, '#sc-view', w)).over); await edit(p); o.push((await measure(p, '#sc-edit', w)).over);
    t(w + 'px 字200%: 詳細・同意の欄・編集で、画面の横はみ出し0', o.every((x) => x <= 0), o); await ctx.close();
  }
  console.log('■ C 641px');
  {
    const { ctx, p } = await open(641, 900, FULL);
    const s = await p.evaluate(() => { const c = (q) => getComputedStyle(document.querySelector(q)); return [c('#viewBox .bfadl .bfck').whiteSpace, c('#viewBox .bfadl+div .bfck').whiteSpace, c('#viewBox .rlink').whiteSpace, c('#viewBox .glance-g').gridTemplateColumns]; });
    await edit(p); s.push(await p.evaluate(() => getComputedStyle(document.querySelector('#careHistList .fld')).minWidth));
    t('641px: 狭い幅の直しは効いていない', s.slice(0, 3).every((x) => x === 'nowrap') && s[3].split(' ').length === 2 && s[4] === 'auto', s); await ctx.close();
  }
  console.log('■ D 生年月日の和暦');
  /* out＝欄の右を超えた分・hit＝重なったほかの字（同じ紙の中の字の箱どうし。上下の行の箱は少し重なるので 4px までは数えない） */
  const wareki = (p) => p.evaluate(() => {
    const e = document.querySelector('#viewBox .bd-w'), box = (n) => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()]; }, A = box(e), hit = [];
    const w = document.createTreeWalker(e.closest('.sheet'), NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (!e.contains(n) && n.textContent.trim() && n.parentElement.getClientRects().length) for (const x of A) for (const y of box(n)) if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > .5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 4) hit.push(n.textContent.trim().slice(0, 10));
    return { text: e.textContent, out: Math.round((Math.max(...A.map((r) => r.right)) - e.closest('.cell').getBoundingClientRect().right) * 10) / 10, hit, lines: new Set(A.map((r) => Math.round(r.top))).size };
  });
  const DAYS = [['1868-10-23', '明治元年10月23日'], ['1912-12-28', '大正元年12月28日'], ['1928-11-28', '昭和3年11月28日'], ['1935-01-10', '昭和10年1月10日'], ['1945-12-28', '昭和20年12月28日'], ['1989-12-28', '平成元年12月28日'], ['2019-05-01', '令和元年5月1日']];
  for (const [w, h] of [[320, 568], [340, 640], [360, 740], [375, 667], [390, 844], [414, 896], [430, 932], [640, 900], [641, 900], [768, 1024], [900, 900], [1280, 900]]) {
    const o = [];
    for (const [iso, jp] of DAYS) { const { ctx, p } = await open(w, h, PLAIN, 0, iso), m = await wareki(p); if (m.text !== jp || m.out > 0 || m.hit.length || (w >= 900 && m.lines !== 1)) o.push(m); await ctx.close(); }
    t(w + 'px: 和暦が隣の欄に出ない・ほかの字に重ならない（明治〜令和の7通り）' + (w >= 900 ? '・1行のまま' : ''), !o.length, o);
  }
  { const { ctx, p } = await open(390, 844, PLAIN); await p.emulateMedia({ media: 'print' }); const s = await p.evaluate(() => getComputedStyle(document.querySelector('#viewBox .bd-w')).whiteSpace); t('紙: 和暦の折り返しの決まりは前のまま', s === 'nowrap', s); await ctx.close(); }
  console.log('■ E 基本情報の段');
  /* rows＝段ごとの項目・tall＝値が3行以上の欄・out＝欄の外に出た字・hit＝重なった字（上下の行の箱は少し重なるので 5px までは数えない） */
  const kihon = (p) => p.evaluate(() => {
    const sec = document.querySelector('#viewBox .w-birth').closest('.sec'), T = [], rows = new Map(), tall = [], out = [], hit = [];
    const box = (e) => { const o = [], k = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); for (let n; (n = k.nextNode());) if (n.textContent.trim()) { const r = document.createRange(); r.selectNodeContents(n); o.push(...[...r.getClientRects()].filter((x) => x.width > 0)); } return o; };
    const lines = (l) => { const m = []; for (const r of l) { const y = (r.top + r.bottom) / 2; if (!m.some((v) => Math.abs(v - y) < 8)) m.push(y); } return m.length; };
    for (const c of sec.querySelectorAll('.cell')) {
      if (!c.getClientRects().length) continue;
      const n = c.querySelector('.lab').textContent, b = c.getBoundingClientRect(), y = Math.round(b.top), v = c.querySelector('.val'), z = lines(box(v));
      const key = [...rows.keys()].find((q) => Math.abs(q - y) <= 1) ?? y; rows.set(key, [...(rows.get(key) || []), n]);
      if (z >= 3) tall.push(n + z);
      for (const r of box(c)) { if (r.right > b.right + .5 || r.left < b.left - .5 || r.bottom > b.bottom + 3) out.push(n); T.push([n, r]); }
    }
    T.forEach(([n, x], i) => T.slice(i + 1).forEach(([m, y]) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > .5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 5) hit.push(n + '/' + m); }));
    return { h: Math.round(sec.getBoundingClientRect().height * 10) / 10, rows: [...rows.values()].map((r) => r.join('・')), tall, out, hit, cert: getComputedStyle(sec.querySelector('.w-cert .val')).fontSize };
  });
  const ROWS = ['氏名・性別・生年月日', '年齢・介護度・認定期間', '負担割合・生保・居室・入居日', '在籍状態・退去日・ご逝去日', '入居期間・BMI・身長・体重', '生活自立度・認知症自立度'], ALL = ROWS.join('・');
  const fit = (m) => !m.tall.length && !m.out.length && !m.hit.length && m.rows.join('・') === ALL, six = (m) => m.rows.join('／') === ROWS.join('／');
  const LONG = { name: '見本 長左衛門之介', birthDate: '1945-12-28', height: '150.5', dischargeDate: '2026-01-10', deathDate: '2026-01-10', careCertStart: '2025-02-01', careCertEnd: '2026-02-27' };
  for (const w of [320, 360, 375, 390, 414, 489, 490]) for (const [id, over] of [[PLAIN, null], [FULL, LONG]]) {
    const { ctx, p } = await open(w, 800, id, 0, '', over), m = await kihon(p);
    t(w + 'px ' + (id === FULL ? '全部の欄が埋まった方' : 'ふつうの方') + ': 19項目が前と同じ順番で6段・値の3行以上0・重なり0・はみ出し0・認定期間15px', fit(m) && six(m) && m.cert === '15px', m);
    if (w === 320) { await p.addStyleTag({ content: '#viewBox .cell *{letter-spacing:.03em !important}' }); const n = await kihon(p); t(w + 'px 字の幅が約5% 広い書体: 日付の欄が1字だけ折れない・重なり0・はみ出し0', fit(n) && six(n) && n.h === m.h, n); }
    await ctx.close();
  }
  for (const w of [320, 375, 390]) for (const [id, over] of [[PLAIN, null], [FULL, LONG]]) {
    const { ctx, p } = await open(w, 800, id, 1, '', over), m = await kihon(p);
    await p.evaluate(() => document.querySelector('#viewBox .w-birth').closest('.sec').classList.remove('sec-kihon')); const b = await kihon(p);
    t(w + 'px 字200% ' + (id === FULL ? '全部の欄が埋まった方' : 'ふつうの方') + ': 順番が同じ・値の3行以上0・重なり0・はみ出し0・段の高さは前（' + b.h + '）以下', fit(m) && m.h <= b.h, m); await ctx.close();
  }
  for (const [nm, id, over] of [['印刷しない帯', FULL, { ...LONG, printHide: { secs: ['basic'] } }], ['退去の方', FULL, { ...LONG, active: false }], ['長い氏名（12字）', FULL, { ...LONG, name: '見本野原 長左衛門之介太郎' }], ['生年月日・認定期間なし', PLAIN, { birthDate: '', careCertStart: '', careCertEnd: '' }], ['身長・体重・ふりがななし', PLAIN, { height: '', weight: '', kana: '' }], ['測定日の無い3桁の体重', PLAIN, { height: '180.5', weight: '120.5' }]]) for (const w of [320, 390]) {
    const { ctx, p } = await open(w, 800, id, 0, '', over), m = await kihon(p), nop = await p.locator('#viewBox .sec-kihon .nop-tag').count();
    t(w + 'px ' + nm + ': 6段・重なり0・はみ出し0', six(m) && !m.out.length && !m.hit.length && nop === (nm === '印刷しない帯' ? 1 : 0), m); await ctx.close();
  }
  /* 目印を外した時（＝前の並び）と、詳細の全部の欄の位置・大きさを比べる */
  const same = (p) => p.evaluate(() => {
    const g = () => JSON.stringify([...document.querySelectorAll('#viewBox .sheet *')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, getComputedStyle(e).fontSize, getComputedStyle(e).borderLeftWidth, getComputedStyle(e).borderRightWidth]; }));
    const s = document.querySelector('#viewBox .sec-kihon'), a = g(); s.classList.remove('sec-kihon'); const b = g(); s.classList.add('sec-kihon'); return a === b;
  });
  for (const w of [491, 560, 640, 641, 1280]) { const { ctx, p } = await open(w, 900, FULL, 0, '', LONG); t(w + 'px: 基本情報もほかの欄も前の並びのまま', await same(p)); await ctx.close(); }
  for (const w of [390, 794]) { const { ctx, p } = await open(w, 900, FULL, 0, '', LONG); await p.emulateMedia({ media: 'print' }); t('紙（画面の幅' + w + 'px）: 前の並びのまま', await same(p)); await ctx.close(); }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); srv.close && srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' 入居者マスタの詳細と編集（幅の狭いスマホ）: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
