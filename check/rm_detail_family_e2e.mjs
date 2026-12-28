/* check/rm_detail_family_e2e.mjs — 入居者マスタの詳細の「家族情報」「事業所」の段を、狭いスマホの画面だけ並べ直した形（代表者の決定 2026-12-28 案A）の通し
 *   node check/rm_detail_family_e2e.mjs [--shots <置き場>]      （部品は check/lib.mjs。Playwright が無い所では終了コード 2）
 * 確かめること（本物の画面・合成データだけ・送信はすべて遮断）:
 *   A. 510px 以下: 家族は1人ずつの段で、住所・電話・緊急連絡先が別の人の段に入らない・落ちない（人数と項目の数が合わない記録・同じ氏名・氏名なし・改行・長い文・0〜6人）
 *   B. 見えている字が二重にならない（片方だけ出す）・全項目が前と同じ順番で出る・字の重なりと欄の外へのはみ出し0・値の字15px（320〜510px・字の幅が5% 広い書体・印刷しない帯・長い名前・デイ6曜日・家族構成図の絵）
 *   C. 字200%（320・375・390px）: 重なり・はみ出し0・段の高さが前より高くならない
 *   D. 511px 以上と紙は、目印があっても無くても同じ */
import fs from 'node:fs';
import { loadPlaywright, startServer } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? process.argv[si + 1] : '';
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 700))); } };
const F = (name, relation, phone, address, emergency) => ({ name, relation, phone, address, emergency: !!emergency });
const A3 = [F('見本 一郎太', '長男', '000-0000-0001', '架空県見本市みどり台1丁目2-3 見本マンション405', 1), F('架空 花子', '長女', '000-0000-0002', '架空県試験市中央町4-5', 1), F('試験 次郎', '次男', '000-0000-0003', '架空県見本市東町67-8')];
const BIZ = { careOffice: 'みほんの丘かくう居宅介護支援センター東', careManager: '見本 計画子', careOfficeTel: '000-000-0001', careOfficeFax: '000-000-0002', welfareEquip: 'かくう福祉用具レンタル見本営業所', welfareEquipStaff: '試験 用具男', welfareEquipTel: '000-000-0003', serviceManager: '架空 責任子', prevCareOffice: 'しけん居宅介護支援事業所', prevCareManager: '試験 前任子', rhythm: { wake: '06:30', sleep: '21:00' } };
const FULL = { ...BIZ, family: A3 }, EMPTY = { careOffice: '', careManager: '', careOfficeTel: '', careOfficeFax: '', family: [F('架空 長女子', '長女', '000-0000-0004', '', 1)] };
const CASES = {
  '3人・全部埋まった方': FULL, '空の欄が多い方': EMPTY, '家族0人': { family: [] },
  '人数と項目の数が合わない（住所は2人目だけ・電話は1人目と3人目・緊急は3人目）': { ...BIZ, family: [F('見本 一郎', '長男', '000-0000-0001', ''), F('架空 花子', '長女', '', '架空県試験市2-2'), F('試験 次郎', '次男', '000-0000-0003', '', 1)] },
  '氏名の無い人・同じ氏名の2人': { family: [F('', '', '000-0000-0001', '架空県見本市1-1'), F('見本 一郎', '', '000-0000-0002', ''), F('見本 一郎', '', '', '架空県見本市3-3', 1)] },
  '6人・改行・長い文・長い担当者名': { ...BIZ, careManager: '見本野原 長左衛門之介太郎', serviceManager: 'みほん・ロングネーム・かくう', family: [...A3, F('見本野原 長左衛門之介太郎', '長男の妻の弟', '000-0000-0004\n000-0000-0005', '架空県見本市\n' + 'みほん台'.repeat(15), 1), F('架空 五郎', '孫', '', ''), F('Longname-Mihon-Kakuu-Shiken', '孫', '00000000000000000000000000', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')] },
  '印刷しない帯': { ...FULL, printHide: { secs: ['family', 'biz', 'geno'] } },
};
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const srv = await startServer(process.cwd(), 0), browser = await chromium.launch(), ID = 'R04';
const svg = (w, h) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#fff" stroke="#000"/><path d="M${w / 4} ${h / 4}H${w * 3 / 4}M${w / 2} ${h / 4}V${h * 3 / 4}" stroke="#000" stroke-width="4"/></svg>`).toString('base64');
async function open(w, over, zoom, geno) {
  const phone = w <= 640, errs = [], ctx = await browser.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || /^(data|blob):/.test(u)) return route.continue();
    if (u.startsWith('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/')) {
      let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
      const v = fx.respond(b); return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(v && v.record ? { ...v, record: { ...v.record, ...over } } : v) });
    }
    return u.includes('.supabase.co/') ? fx.routes[0].handle(route) : route.abort();
  });
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, { ...fx.storage, ...(geno ? { su_genograms: JSON.stringify({ [ID]: { name: fx.respond({ action: 'getResident', id: ID }).record.name, image: geno, updatedAt: '2026-01-01T00:00:00Z' } }) } : {}) });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(String(e.message).slice(0, 200)));
  p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.clock.setFixedTime(new Date('2026-01-14T10:00:00+09:00')); await p.goto(srv.url + '/resident-master.html');
  await p.waitForFunction(() => document.querySelectorAll('#rosterBox .rrow').length === 16, null, { timeout: 30000 });
  await p.evaluate((z) => { const b = document.querySelector('.sui-band'), x = b && [...b.querySelectorAll('button')].pop(); if (x) x.click(); if (z) document.documentElement.style.fontSize = '200%'; }, zoom);
  await p.click('#rosterBox .rrow[data-id="' + ID + '"]'); await p.waitForSelector('#viewBox .sheet .biz-geno-row'); await p.waitForTimeout(500);
  /* デイ利用日は週間計画から来る欄。6曜日を本物の描き方（dayUseHtml → patchDayUse）で入れる */
  await p.evaluate((id) => { const L = '10:00〜15:00'; window.a4DaysFor = () => ({ state: 'ok', days: { 0: L, 1: L, 2: L, 3: L, 4: L, 5: L } }); window.a4DayMap = window.a4DayMap || {}; window.patchDayUse({ id });
    const q = (s) => [...document.querySelectorAll('#viewBox .sec-lbl')].find((e) => e.textContent === s).parentElement; q('家族情報').dataset.t = 'fam'; q('事業所').dataset.t = 'biz'; document.querySelector('.biz-geno-row').dataset.t = 'row'; }, ID);
  return { ctx, p, errs };
}
/* 見えている字だけを読む。cells＝欄ごとの [見出し, 値]・hit＝重なり（続く2行の字の箱はふだんも少し重なるので、字の大きさの約1/3までは数えない）・out＝欄か段の外・small＝15px 未満の値 */
const read = (p) => p.evaluate(() => {
  const T = [], hit = [], out = [], small = [], R = {}, lap = 5 * parseFloat(getComputedStyle(document.documentElement).fontSize) / 16, S = (n) => document.querySelector('[data-t="' + n + '"]');
  const box = (e) => { const o = [], k = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); for (let n; (n = k.nextNode());) if (n.textContent.trim()) { const r = document.createRange(); r.selectNodeContents(n); const sp = parseFloat(getComputedStyle(n.parentElement).fontSize) * .3; o.push(...[...r.getClientRects()].filter((x) => x.width > sp)); } return o; };   /* 行の終わりにぶら下がる空白だけの箱は数えない */
  for (const n of ['fam', 'biz']) {
    const b = S(n).querySelector('.sec-body').getBoundingClientRect();
    R[n] = [...S(n).querySelectorAll('.cell')].filter((c) => c.getClientRects().length).map((c) => {
      const l = c.querySelector('.lab'), v = l.nextElementSibling, q = c.getBoundingClientRect();
      for (const r of box(c)) { if (r.right > q.right + .5 || r.left < q.left - .5 || r.right > b.right + .5 || r.bottom > q.bottom + 3) out.push(l.textContent); T.push([l.textContent + '「' + v.textContent.slice(0, 8), r]); }
      if (parseFloat(getComputedStyle(v).fontSize) < 15) small.push(l.textContent);
      return [l.textContent, v.textContent];
    });
    R[n + 'Text'] = S(n).innerText;
  }
  T.forEach(([n, x], i) => T.slice(i + 1).forEach(([m, y]) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > .5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > lap) hit.push(n + '/' + m); }));
  const g = document.querySelector('.geno-box').getBoundingClientRect(), z = S('biz').getBoundingClientRect(), s = document.querySelector('#viewBox .sheet').getBoundingClientRect();
  return { ...R, hit, out, small, h: Math.round(S('fam').getBoundingClientRect().height + S('row').getBoundingClientRect().height), over: Math.max(document.documentElement.scrollWidth, innerWidth) - innerWidth, below: g.top >= z.bottom - 1 && g.width > s.width * .8 && g.right <= s.right, gh: g.height };
});
/* 前の並び（目印を外し、1人ずつの段を取り除いた形）にする */
const strip = (p) => p.evaluate(() => { document.querySelectorAll('.sec-fam').forEach((e) => e.classList.remove('sec-fam')); document.querySelectorAll('.biz-frame').forEach((e) => e.classList.remove('biz-frame')); document.querySelectorAll('.fam-n').forEach((e) => e.remove()); const r = document.querySelector('.biz-geno-row'); r.classList.remove('biz-geno-row'); });
const LAB = ['ご家族氏名', '住所', '電話番号', '緊急連絡先'];
const want = (fam) => (fam.length ? fam : [{}]).flatMap((f, i) => { const no = fam.length > 1 ? '(' + (i + 1) + ') ' : '', who = !fam.length ? '' : f.name ? f.name + (f.relation ? '（' + f.relation + '）' : '') : '（氏名未記載）'; return [[LAB[0], who ? no + who : '　'], [LAB[1], f.address ? no + f.address : '　'], [LAB[2], f.phone ? no + f.phone : '　'], [LAB[3], f.emergency ? no + who : '　']]; });
const BL = '居宅介護支援事業所・介護支援専門員・電話番号・FAX番号・福祉用具・担当者・電話番号・サ責・前の居宅・前の担当・デイ利用日・生活リズム';
const ok = (m, fam) => !m.hit.length && !m.out.length && !m.small.length && m.over <= 0 && m.below && JSON.stringify(m.fam) === JSON.stringify(want(fam)) && m.biz.map((c) => c[0]).join('・') === BL;
const once = (m, fam) => fam.every((f) => !f.phone || f.phone.includes('\n') || m.famText.split(f.phone).length === 2);

try {
  console.log('■ A・B 510px 以下');
  for (const w of [320, 360, 375, 390, 414, 480, 509, 510]) for (const [nm, over] of Object.entries(CASES)) {
    if (w !== 320 && w !== 390 && w !== 510 && over !== FULL && over !== EMPTY) continue;
    const { ctx, p, errs } = await open(w, over), m = await read(p), fam = over.family;
    t(w + 'px ' + nm + ': 値がその人の段だけにある・全項目が同じ順番・二重に出ない・重なり0・はみ出し0・15px・家族構成図は下', ok(m, fam) && once(m, fam) && !errs.length, { ...m, errs });
    if (over.careOffice && over.family === A3) t(w + 'px ' + nm + ': 事業所の値がどれも落ちない', Object.values(BIZ).filter((x) => typeof x === 'string').every((x) => m.biz.some((c) => c[1] === x)), m.biz);
    if (w === 320 || w === 390) { await p.addStyleTag({ content: '#viewBox .cell *{letter-spacing:.05em !important}' }); const n = await read(p); t(w + 'px ' + nm + ': 字の幅が5% 広い書体でも、重なり0・はみ出し0', ok(n, fam), n); }
    await ctx.close();
  }
  for (const [w, h] of [[900, 500], [400, 900]]) for (const px of [320, 390]) {
    const { ctx, p } = await open(px, FULL, 0, svg(w, h)), m = await read(p), g = await p.evaluate(() => { const i = document.querySelector('.geno-img'), a = i.getBoundingClientRect(), b = i.parentElement.getBoundingClientRect(); return { in: a.left >= b.left - .5 && a.right <= b.right + .5 && a.bottom <= b.bottom + .5, r: a.width / a.height, h: b.height }; });
    t(px + 'px 家族構成図の絵（' + w + '×' + h + '）: 枠の中に収まり、縦横の比が崩れない', ok(m, A3) && g.in && Math.abs(g.r - w / h) < .02, g); await ctx.close();
  }
  /* 縦長の図: 前の並びより、図の幅が小さくならない・段が高くならない（510px は図の幅だけ。段は前より高くなる幅） */
  for (const px of [320, 390, 430, 480, 510]) {
    const { ctx, p } = await open(px, { ...FULL }, 0, svg(400, 900)), g = () => p.evaluate(() => { const i = document.querySelector('.geno-img').getBoundingClientRect(), b = document.querySelector('.geno-box').getBoundingClientRect(); return { w: i.width, h: i.height, r: i.width / i.height, mid: Math.abs((i.left + i.right) - (b.left + b.right)) < 2 }; });
    const a = await g(), h = (await read(p)).h; await strip(p); const b = await g(), k = (await read(p)).h;
    t(px + 'px 縦長の家族構成図（400×900）: 高さ330px まで・真ん中・比が崩れない・図は前より小さくない' + (px < 510 ? '・段は前より高くない' : ''), a.h <= 330.5 && a.mid && Math.abs(a.r - 4 / 9) < .02 && a.w >= b.w - .5 && (px === 510 || h <= k), { a, h, b, k }); await ctx.close();
  }
  { const { ctx, p } = await open(390, FULL), h = await p.evaluate(() => { const s = document.querySelector('.sec-fam'); s.querySelector('.sec-lbl').click(); return [s.classList.contains('folded'), s.getBoundingClientRect().height, s.querySelector('.sec-body').getClientRects().length]; }); t('390px: 家族情報の欄をたためる', h[0] && h[1] < 60 && !h[2], h);
    const hit = await p.evaluate(() => { window.__g = ''; window.openGenogram = (x) => { window.__g = x; }; document.querySelector('.geno-box').click(); return window.__g; }); t('390px: 家族構成図の枠を押すと、その方の家族構成図を開く', hit === ID, hit); await ctx.close(); }
  console.log('■ C 字200%');
  for (const w of [320, 375, 390]) for (const nm of ['3人・全部埋まった方', '空の欄が多い方', '人数と項目の数が合わない（住所は2人目だけ・電話は1人目と3人目・緊急は3人目）']) {
    const { ctx, p } = await open(w, CASES[nm], 1), m = await read(p); await strip(p); const b = await read(p);
    t(w + 'px 字200% ' + nm + ': 重なり0・はみ出し0・段の高さは前（' + b.h + '）以下', ok(m, CASES[nm].family) && m.h <= b.h, m); await ctx.close();
  }
  console.log('■ D 511px 以上と紙');
  const same = async (p) => { const g = () => p.evaluate(() => JSON.stringify([...document.querySelectorAll('#viewBox .sheet *')].filter((e) => !e.closest('.fam-n')).map((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return [r.x, r.y, r.width, r.height, s.fontSize, s.borderLeftWidth, s.borderTopWidth]; }))); const n = await p.evaluate(() => { const e = document.querySelector('.fam-n'); return !!e && !e.getClientRects().length; }), a = await g(); await strip(p); return n && a === await g(); };
  for (const w of [511, 640, 641, 1280]) { const { ctx, p } = await open(w, FULL); t(w + 'px: 前の並びのまま・1人ずつの段は出ない', await same(p)); await ctx.close(); }
  for (const w of [390, 794]) { const { ctx, p } = await open(w, FULL); await p.emulateMedia({ media: 'print' }); const n = await p.evaluate(() => [!document.querySelector('.fam-n').getClientRects().length, !!document.querySelector('.sec-fam .row-cells').getClientRects().length, getComputedStyle(document.querySelector('.biz-geno-row')).flexWrap]); t('紙（画面の幅' + w + 'px）: 項目ごとの行だけが出る・家族構成図は事業所の右のまま', n[0] && n[1] && n[2] === 'nowrap', n); await ctx.close(); }
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); const { ctx, p } = await open(390, FULL); await p.locator('.sec-fam').screenshot({ path: SHOTS + '/rm-detail-family-390.png' }); await p.locator('.biz-geno-row').screenshot({ path: SHOTS + '/rm-detail-office-390.png' }); await ctx.close(); }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); srv.close && srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' 入居者マスタの詳細の家族情報・事業所（狭いスマホ）: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
