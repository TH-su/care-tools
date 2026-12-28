/* check/rm_edit_narrow_e2e.mjs — 入居者マスタの編集の画面の狭い欄（医療支援経過・病名・支援経過・過去の臨時薬・事業所）を、スマホの幅だけ2〜3段に折り返した形（代表者の決定 2026-12-28 案A）の通し
 *   node check/rm_edit_narrow_e2e.mjs [--shots <置き場>]      （部品は check/lib.mjs。Playwright が無い所では終了コード 2）
 * 「前の並び」は、resident-master.css の EDNRW-BEGIN〜EDNRW-END を外して配った同じ画面。確かめること（本物の画面・合成データだけ・送信はすべて横取り）:
 *   A. 320〜640px: どの欄も前の並びより狭くない・見切れが増えない・担当医と医療機関と発症時期の欄の幅・はみ出し0・重なり0・押す物44px 以上・字16px 以上・見た目の順番＝打つ順・対象でない欄は幅も高さも同じ
 *   B. 320px 未満・字200%・字の幅が5%・10% 広い書体: 対象の5か所の中のはみ出し0・重なり0・見出しの字の切れ0、画面全体のはみ出しは前の並びより増えない（280px 以上は0）。
 *      240px は、対象でない欄（基本情報の「薬の有無」など）が前から右へ出る書体がある（GitHub の書体で 9px・前の並びも同じ量）ので、画面全体は前と比べる
 *   C. 保存で送る中身と Tab の順が、前の並びと1字も違わない（そのまま・足す・消す・直す・空にする・全部・記録の無い方）。取り込んだ記録は打てないまま
 *   D. 641px 以上と紙は、前の並びと全部の欄の位置・大きさが同じ。スマホからの紙は、字を大きくしていても支援経過の欄の高さが前と同じ（新しく切れない）。刷った後（取り消した時も）は見ていた所へ戻る。60秒以内に続けて刷っても高さが戻らない
 *   E. 開いたまま幅が変わった時（横に向ける・戻す）、支援経過の内容が隠れない。手で広げた欄は手の高さを保つ。広い幅どうしでは高さに触らない */
import fs from 'node:fs';
import path from 'node:path';
import { loadPlaywright, startServer } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? process.argv[si + 1] : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 700))); } };
const L = '架空の長い記載です。見本の文を続けて入れて、折り返しと欄の幅を確かめます。', ID = 'R04';
const FULL = {
  medicalSupportLog: [{ date: '2026-01-08', doctor: '見本 医師一', clinic: 'みほん内科循環器クリニック', text: '架空の記録。' + L, source: 'manual' }, { date: '2025-12-18', doctor: '架空 整形太郎', clinic: 'かくう整形外科リハビリテーション病院', text: '架空の記録', source: 'manual' }, { date: '2025-12-04', doctor: '見本 医師一', clinic: 'みほん内科循環器クリニック', text: '取り込んだ架空の記録', source: 'vma', srcId: 'v1' }, { date: '2025-11-20', doctor: '', clinic: '', text: '担当医の無い記録', source: 'manual' }],
  diseases: [{ name: '架空性みほん症候群・見本型かくう症の混合型', onset: '2019年10月頃', hospital: 'みほん内科循環器クリニック' }, { name: '見本症', onset: '平成24年', hospital: '架空総合病院 循環器内科' }, { name: '架空部みほん骨折（見本術後）', onset: '令和3年11月15日', hospital: 'かくう整形外科リハビリテーション病院' }, { name: '見本病', onset: '60歳代', hospital: '' }], bfSaved: true,
  supportLog: [{ date: '2026-01-05', text: L }, { date: '2025-12-20', text: 'ご家族の面会あり。', hide: true }], medsPastLog: [{ date: '2025-12-01', text: '架空抗菌錠100mg 1回1錠 1日3回 毎食後 5日分' }, { date: '2025年9月ごろ', text: '架空うがい液' }],
  careOffice: 'みほんの丘かくう居宅介護支援センター', careManager: '見本 計画子', careOfficeTel: '000-0000-0001', careOfficeFax: '000-0000-0002', welfareEquip: 'かくう福祉用具レンタル見本営業所', welfareEquipStaff: '試験 用具男', welfareEquipTel: '000-0000-0003', serviceManager: '架空 責任子', prevCareOffice: 'しけん居宅介護支援事業所', prevCareManager: '試験 前任子' };
const NONE = { medicalSupportLog: [], diseases: [], supportLog: [], medsPastLog: [], careOffice: '', careManager: '', welfareEquip: '' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const css = fs.readFileSync('resident-master.css', 'utf8'), before = css.replace(/\/\* EDNRW-BEGIN[\s\S]*?\/\* EDNRW-END \*\/\n/, '');
t('見た目の区間（EDNRW）が resident-master.css に1つある', before.length < css.length);
const srv = await startServer(process.cwd(), 0), browser = await chromium.launch();

async function open(w, { old = false, over = FULL, zoom = 0 } = {}) {
  const phone = w <= 640, errs = [], sent = [];
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (old && u.startsWith(srv.url + '/resident-master.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: before });
    if (u.startsWith(srv.url) || /^(data|blob):/.test(u)) return route.continue();
    if (u.startsWith('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/')) {
      let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
      if (/save/i.test(b.action || '')) sent.push(b);
      const v = fx.respond(b); return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(v && v.record ? { ...v, record: { ...v.record, ...over } } : v) });
    }
    return u.includes('.supabase.co/') ? fx.routes[0].handle(route) : route.abort();
  });
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, fx.storage);
  const p = await ctx.newPage(); p.on('dialog', (d) => d.accept()); p.on('pageerror', (e) => errs.push(String(e.message).slice(0, 200)));
  p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.clock.setFixedTime(new Date('2026-01-14T10:00:00+09:00')); await p.goto(srv.url + '/resident-master.html');
  await p.waitForFunction(() => document.querySelectorAll('#rosterBox .rrow').length === 16, null, { timeout: 30000 });
  await p.evaluate((z) => { const b = document.querySelector('.sui-band'), x = b && [...b.querySelectorAll('button')].pop(); if (x) x.click(); if (z) document.documentElement.style.fontSize = '200%'; }, zoom);
  await p.click('#rosterBox .rrow[data-id="' + ID + '"]'); await p.waitForSelector('#viewBox .sheet');
  await p.evaluate(() => document.querySelector('#editBtn').click()); await p.waitForSelector('#sc-edit #saveBtn');
  await p.evaluate(() => document.querySelectorAll('#sc-edit details').forEach((d) => { d.open = true; })); await p.waitForTimeout(300);
  return { ctx, p, errs, sent };
}
/* 編集の画面の打つ欄・押す物を全部（DOM の順＝Tab の順）。b＝対象の5か所の名前（ほかは空）・cut＝入れた字が欄に入り切らない */
const read = (p) => p.evaluate(() => {
  const of = document.querySelector('#editBox [data-k="careOffice"]').closest('.fgrid'), box = (e) => (e.closest('#medLogList,#bfDisList,#supportList,#medsPastList') || {}).id || (of.contains(e) ? 'office' : '');
  const F = [...document.querySelectorAll('#editBox input,#editBox select,#editBox textarea,#editBox button')].filter((e) => e.getClientRects().length).map((e) => {
    const r = e.getBoundingClientRect(), d = e.dataset, s = getComputedStyle(e);
    return { k: box(e) + '|' + (d.k || d.mk || d.sk || d.pk || d.bftx || e.className || e.type), b: box(e), tag: e.tagName, type: e.type, w: r.width, h: r.height, l: r.left, t: r.top, r: r.right, bt: r.bottom, fs: parseFloat(s.fontSize), ro: !!e.readOnly, cut: e.tagName === 'INPUT' && e.type === 'text' && e.scrollWidth > e.clientWidth };
  });
  const T = F.filter((f) => f.b), hit = [], bad = [], order = [], edge = of.closest('.cd').getBoundingClientRect().right - parseFloat(getComputedStyle(of.closest('.cd')).paddingRight);
  T.forEach((a, i) => { if (a.r > edge + .6) bad.push(a.k + ' ' + Math.round(a.r - edge)); T.slice(i + 1).forEach((c) => { if (Math.min(a.r, c.r) - Math.max(a.l, c.l) > .6 && Math.min(a.bt, c.bt) - Math.max(a.t, c.t) > .6) hit.push(a.k + '/' + c.k); });
    const n = T[i + 1]; if (n && n.b === a.b && !(n.t >= a.bt - 1 || n.l >= a.r - 1)) order.push(a.k + '→' + n.k); });
  /* 見出しの字が、欄に重ならない・枠の外へ出ない */
  for (const e of document.querySelectorAll('#medLogList label,#supportList label,#medsPastList label,.bfe-lab,.fam-del')) if (e.closest('#medLogList,#supportList,#medsPastList,#bfDisList')) { const g = document.createRange(); g.selectNodeContents(e); for (const x of g.getClientRects()) { if (x.right > edge + .6) bad.push('字 ' + e.textContent.slice(0, 8)); if (!e.matches('.rowchk,.fam-del')) for (const c of T) if (Math.min(x.right, c.r) - Math.max(x.left, c.l) > .6 && Math.min(x.bottom, c.bt) - Math.max(x.top, c.t) > 3) hit.push('字 ' + e.textContent.slice(0, 8) + '/' + c.k); } }
  /* 対象の5か所の中の物は、箱も含めて1つも枠の右へ出ない */
  for (const b of [...document.querySelectorAll('#medLogList,#supportList,#medsPastList,#bfDisList'), of]) for (const e of [b, ...b.querySelectorAll('*')]) if (e.getClientRects().length && e.getBoundingClientRect().right > edge + .6) bad.push('箱 ' + (e.className || e.id || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().right - edge));
  return { F, hit, bad, order, over: Math.max(document.documentElement.scrollWidth, innerWidth) - document.documentElement.clientWidth };
});
const W = (m, k) => Math.round(m.F.find((f) => f.k === k).w);
const five = (m) => !m.hit.length && !m.bad.length && !m.order.length, clean = (m) => five(m) && m.over <= 0;

try {
  console.log('■ A 欄の幅と見切れ（前の並びと比べる）');
  {
    const O = await open(390, { old: true }), N = await open(390);
    for (const w of [320, 340, 359, 360, 375, 377, 378, 390, 414, 453, 454, 480, 501, 502, 560, 583, 600, 639, 640]) {
      for (const x of [O, N]) await x.p.setViewportSize({ width: w, height: 844 });
      const o = await read(O.p), n = await read(N.p), pair = n.F.map((f, i) => [o.F[i], f]);
      t(w + 'px: 欄の数と順番が前と同じ', o.F.length === n.F.length && pair.every(([a, b]) => a.k === b.k));
      const nar = pair.filter(([a, b]) => b.tag !== 'BUTTON' && b.w < a.w - .6).map(([a, b]) => b.k + ' ' + Math.round(a.w) + '→' + Math.round(b.w)), more = pair.filter(([a, b]) => b.cut && !a.cut).map(([, b]) => b.k), oth = pair.filter(([a, b]) => !b.b && (Math.abs(a.w - b.w) > .01 || Math.abs(a.h - b.h) > .01)).map(([, b]) => b.k);
      t(w + 'px: 前より狭い欄0・新しい見切れ0・対象でない欄は同じ大きさ', !nar.length && !more.length && !oth.length, { nar, more, oth });
      const cut = (m) => m.F.filter((f) => f.b && f.cut).length, d = W(n, 'medLogList|doctor'), c = W(n, 'medLogList|clinic'), s = W(n, 'bfDisList|diseases.0.onset'), x = W(n, 'supportList|text');
      t(w + 'px: 担当医140px 以上・医療機関270px 以上・発症時期160px 以上・支援経過の内容240px 以上・見切れが前より少ない', d >= 140 && c >= 270 && s >= 160 && x >= 240 && cut(n) < cut(o), { d, c, s, x, 前: cut(o), 後: cut(n) });
      t(w + 'px: はみ出し0・重なり0・見た目の順番＝打つ順', clean(n), { hit: n.hit.slice(0, 5), bad: n.bad.slice(0, 5), order: n.order, over: n.over });
      const sm = n.F.filter((f) => f.b && !/checkbox/.test(f.type) && (f.h < 43.9 || (f.tag !== 'BUTTON' && f.fs < 16))).map((f) => f.k + ' ' + f.h + ' ' + f.fs); t(w + 'px: 押す物・打つ欄は44px 以上、打つ字は16px 以上', !sm.length, sm);
    }
    const ro = (m) => m.F.filter((f) => f.ro).map((f) => f.k); const a = await read(O.p), b = await read(N.p);
    t('取り込んだ記録（訪問診療より取込）は打てないまま・削除のボタンは出ない', ro(b).filter((k) => k.startsWith('medLog')).length === 4 && JSON.stringify(ro(a)) === JSON.stringify(ro(b)) && await N.p.locator('#medLogList [data-mdel]').count() === 3);
    const al = await N.p.$$eval('#bfDisList .bfet', (l) => l.map((e) => e.getAttribute('aria-label'))); t('病名の欄は、読み上げの名前（既往歴・発症時期・医療機関）を持つ', al.length === 12 && al.every((x, i) => x === ['既往歴', '発症時期', '医療機関'][i % 3]), al);
    t('画面のエラー・CSP の違反 0', !O.errs.length && !N.errs.length, N.errs); await O.ctx.close(); await N.ctx.close();
  }
  console.log('■ B 320px 未満・字200%・字の幅が広い書体');
  for (const [w, zoom, wide] of [[240, 0, 0], [280, 0, 0], [300, 0, 0], [320, 1, 0], [375, 1, 0], [390, 1, 0], [240, 0, 5], [280, 0, 5], [320, 0, 5], [360, 0, 5], [390, 0, 5], [640, 0, 5], [320, 1, 5], [240, 0, 10], [280, 0, 10], [320, 0, 10], [390, 0, 10]]) {
    const M = [], nm = w + 'px' + (zoom ? ' 字200%' : '') + (wide ? ' 字の幅+' + wide + '%' : '');
    for (const old of [true, false]) {
      const { ctx, p } = await open(w, { old, zoom }); if (wide) await p.addStyleTag({ content: '#editBox *{letter-spacing:' + wide / 100 + 'em !important}' });
      M.push(await read(p)); if (SHOTS && !old && w === 320 && zoom && !wide) await p.screenshot({ path: path.join(SHOTS, 'rm-edit-320-200.png'), fullPage: true }); await ctx.close();
    }
    const [o, m] = M;
    t(nm + ': 対象の5か所の中のはみ出し0・重なり0・順番が同じ', five(m), { hit: m.hit.slice(0, 5), bad: m.bad.slice(0, 5), order: m.order });
    t(nm + ': 画面全体のはみ出しは前より増えない' + (w >= 280 ? '・0' : ''), m.over <= o.over && (w < 280 || m.over <= 0), { 前: o.over, 後: m.over });
  }
  console.log('■ C 保存で送る中身と Tab の順');
  const first = (p, s) => p.locator(s).first(), last = (p, s) => p.locator(s).last();
  const ACT = {
    'そのまま保存': async () => {},
    '足す': async (p) => { for (const id of ['#medLogAdd', '#medsPastAdd', '#supportAdd', '#bfDisAdd']) await p.click(id); await first(p, '#medLogList [data-mk=doctor]').fill('試験 追加医'); await first(p, '#medLogList [data-mk=clinic]').fill('架空追加クリニック'); await first(p, '#medLogList [data-mk=text]').fill('足した記録\n2行目'); await first(p, '#medsPastList [data-pk=text]').fill('架空頓服錠'); await p.locator('#supportList [data-si="0"] [data-sk=text]').fill('足した経過'); await last(p, '#bfDisList [data-bftx$=".name"]').fill('足した架空の病名'); await last(p, '#bfDisList [data-bftx$=".onset"]').fill('令和7年'); await last(p, '#bfDisList [data-bftx$=".hospital"]').fill('架空医院'); },
    '消す': async (p) => { for (const s of ['[data-mdel]', '[data-pdel]', '[data-sdel]']) if (await p.locator(s).count()) await first(p, s).click(); },
    '直す（日付・並べ替え・印刷しない・事業所）': async (p) => { await p.locator('#medLogList [data-mk=date]').nth(1).fill('2025-10-01'); await last(p, '#medLogList [data-mk=clinic]').fill('  架空医院 '); await first(p, '#medsPastList [data-pk=date]').fill('2025-12-02'); await first(p, '#supportList [data-sk=date]').fill('2025-11-01'); await first(p, '#supportList [data-sk=date]').blur(); await first(p, '#supportList [data-shide]').check(); await p.locator('#editBox [data-k=careOffice]').fill('直した架空の事業所'); await p.locator('#editBox [data-k=welfareEquipTel]').fill('000-0000-0009'); await p.locator('#bfDisList .bfet').nth(4).fill('昭和60年'); },
    '空にする': async (p) => { for (const s of ['#medLogList [data-mk=doctor]', '#medLogList [data-mk=clinic]', '#medLogList [data-mk=text]', '#medLogList [data-mk=date]', '#medsPastList [data-pk=text]', '#supportList [data-sk=text]']) await first(p, s).fill(''); for (let i = 0; i < 3; i++) await p.locator('#bfDisList .bfet').nth(i).fill(''); await p.locator('#editBox [data-k=careManager]').fill(''); },
  };
  ACT['足す→直す→消す→空にする'] = async (p) => { for (const k of ['足す', '直す（日付・並べ替え・印刷しない・事業所）', '消す', '空にする']) await ACT[k](p); };
  for (const w of [320, 390, 640]) for (const [nm, over] of [['全部埋まった方', FULL], ['記録の無い方', NONE]]) for (const k of Object.keys(ACT)) {
    if (over === NONE && /直す|空に/.test(k)) continue;
    const R = [];
    for (const old of [true, false]) {
      const { ctx, p, sent, errs } = await open(w, { old, over }); await ACT[k](p);
      const n = await p.evaluate(() => [...document.querySelectorAll('#medLogList,#bfDisList,#supportList,#medsPastList')].map((b) => b.children.length)); await p.click('#saveBtn'); for (let i = 0; i < 60 && !sent.length; i++) await p.waitForTimeout(50);
      R.push({ s: JSON.stringify(sent), n: JSON.stringify(n), c: sent.length, errs }); await ctx.close();
    }
    t(w + 'px ' + nm + '・' + k + ': 送る中身が1字も違わない・行の数が同じ', R[1].c === 1 && R[0].s === R[1].s && R[0].n === R[1].n && !R[1].errs.length, { 数: R.map((r) => r.c), 行: R.map((r) => r.n), 長さ: R.map((r) => r.s.length), e: R[1].errs });
  }
  {
    const R = [];
    for (const old of [true, false]) { const { ctx, p } = await open(390, { old }), o = [];
      for (const s of ['#editBox [data-k=careOffice]', '#bfDisList .bfet', '#medsPastList input', '#supportList input', '#medLogList input']) { await first(p, s).focus(); for (let i = 0; i < 26; i++) { o.push(await p.evaluate(() => { const e = document.activeElement, d = e.dataset; return e.tagName + (d.k || d.mk || d.sk || d.pk || d.bftx || e.className || e.id); })); await p.keyboard.press('Tab'); } }
      R.push(o.join(' ')); await ctx.close(); }
    t('390px: 5か所を通して Tab を押した時に止まる所の順が前と同じ', R[0] === R[1] && /doctor.*clinic/.test(R[1]), R[1].slice(0, 300));
  }
  console.log('■ D 広い幅と紙');
  const geo = (p) => p.evaluate(() => JSON.stringify([...document.querySelectorAll('#sc-edit *')].map((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return [r.x, r.y, r.width, r.height, s.fontSize, s.borderTopWidth, s.borderTopColor, s.paddingTop, s.display]; })));
  for (const w of [641, 700, 899, 1280]) { const G = []; for (const old of [true, false]) { const { ctx, p } = await open(w, { old }); G.push(await geo(p)); await p.emulateMedia({ media: 'print' }); G.push(await geo(p)); await ctx.close(); } t(w + 'px: 画面も紙も前の並びと同じ', G[0] === G[2] && G[1] === G[3] && G[0].length > 1000); }
  /* スマホからの紙。支援経過の内容の高さは画面で測った値（px）が紙にも残るので、紙に入る合図（beforeprint）で折り返す前の幅で測り直す。
     z＝端末の基準の字の大きさ。前の並びは測り直しの無い元の動きで測る（合図を送らず、幅が変わった時の測り直しも supPrinting_ で止める） */
  /* 字の大きさが半端な時（22.5px など）、同じ画面でも字の幅と高さの丸めが揺れて、対象でない欄が 1px ほどずれる事がある。対象でない欄の位置と大きさ、その下へ送られる位置だけ 2px まで同じと数え、支援経過の中の幅・高さと、どの欄も見た目の値はぴったり比べる */
  const same = (a, b, sup) => { const A = JSON.parse(a), B = JSON.parse(b); return A.length === B.length && A.every((x, i) => x.every((v, j) => v === B[i][j] || (j < 4 && !(sup[i] && j > 1) && Math.abs(v - B[i][j]) <= 2))); };
  const inSup = (p) => p.evaluate(() => [...document.querySelectorAll('#sc-edit *')].map((e) => !!e.closest('#supportList')));
  const LONG = { ...FULL, supportLog: Array.from({ length: 12 }, (_, i) => ({ date: '2026-01-' + String(12 - i).padStart(2, '0'), text: (L + L + L + L).slice(0, 25 + i * 11) + (i % 3 ? '' : '\n改行の行') })) };
  const ta = (p) => p.$$eval('#supportList .slog-ta', (l) => ({ h: l.map((e) => Math.round(e.getBoundingClientRect().height * 10) / 10).join(), cut: l.filter((e) => e.scrollHeight > e.clientHeight + 1).length }));
  const big = (p, z) => p.evaluate((x) => { document.documentElement.style.fontSize = x + '%'; growAllSupport(); }, z), fire = (p, n) => p.evaluate((x) => { dispatchEvent(new Event(x)); }, n);
  for (const [w, z] of [[320, 100], [390, 100], [640, 100], [320, 200], [390, 150], [390, 200]]) {
    const G = [];
    for (const old of [true, false]) {
      const { ctx, p } = await open(w, { old, over: LONG }); await big(p, z); const s0 = await ta(p); if (old) await p.evaluate(() => { supPrinting_ = true; }); else await fire(p, 'beforeprint'); await p.emulateMedia({ media: 'print' });
      const g = await geo(p); await p.setViewportSize({ width: 718, height: 1000 }); const a4 = await ta(p); await p.setViewportSize({ width: w, height: 844 }); await p.emulateMedia({ media: null }); if (!old) await fire(p, 'afterprint');
      const s1 = await ta(p); G.push({ g, a4, sup: await inSup(p), back: s1.h === s0.h && !s1.cut }); await ctx.close();
    }
    t(w + 'px 字' + z + '% からの紙: 前の並びと同じ（支援経過の高さも・A4 の幅で切れる数も）・刷った後は画面の高さに戻る', same(G[0].g, G[1].g, G[1].sup) && G[1].sup.some(Boolean) && G[0].a4.h === G[1].a4.h && G[1].a4.cut <= G[0].a4.cut && G[1].back, { 欄の位置: same(G[0].g, G[1].g, G[1].sup), 前: G[0].a4, 後: G[1].a4, 戻る: G[1].back });
  }
  /* 刷った後・取り消した時の見ていた所。12件の最後の行を見ている所から刷る */
  const row12 = (p) => p.evaluate(() => Math.round(document.querySelector('#supportList .fam-row:last-child').getBoundingClientRect().top)), toRow = (p) => p.evaluate(() => { const e = document.querySelector('#supportList .fam-row:last-child'); scrollBy(0, e.getBoundingClientRect().top - 340); });
  for (const w of [320, 390, 640]) {
    const { ctx, p } = await open(w, { over: LONG }); await toRow(p); await p.waitForTimeout(100); const a = await row12(p), R = [];
    for (let i = 0; i < 2; i++) { await fire(p, 'beforeprint'); await p.emulateMedia({ media: 'print' }); await p.waitForTimeout(100); await p.emulateMedia({ media: null }); await fire(p, 'afterprint'); await p.waitForTimeout(150); R.push(await row12(p)); }
    await fire(p, 'beforeprint'); await fire(p, 'afterprint'); await p.waitForTimeout(150); R.push(await row12(p)); await ctx.close();
    t(w + 'px: 刷った後（2回・取り消しも）、12件目の行が見ていた所から動かない', R.every((x) => Math.abs(x - a) <= 1), { 前: a, 後: R });
  }
  /* 60秒の保険。時計を進めて確かめる */
  for (const end of [true, false]) {
    const { ctx, p } = await open(390, { over: LONG }); await p.clock.install({ time: new Date('2026-01-14T10:00:00+09:00') }); const s0 = await ta(p);
    await fire(p, 'beforeprint'); const p1 = await ta(p); if (end) await fire(p, 'afterprint'); await p.clock.runFor(40000); await fire(p, 'beforeprint'); await p.clock.runFor(30000); const p2 = await ta(p);
    await toRow(p); const y0 = await row12(p); await p.clock.runFor(31000); const s1 = await ta(p), y1 = await row12(p); await ctx.close();
    t('390px: 60秒以内に2回目を刷っても、1回目の保険で低い高さに戻らない・2回目の保険では戻り、見ている行は動かない（1回目の終わりの合図 ' + (end ? 'あり' : 'なし') + '）', p1.h !== s0.h && p2.h === p1.h && s1.h === s0.h && Math.abs(y1 - y0) <= 1, { s0: s0.h, p1: p1.h, p2: p2.h, s1: s1.h, y: [y0, y1] });
  }
  console.log('■ E 開いたまま幅が変わった時');
  for (const [w, x] of [[375, 480], [375, 535], [390, 454], [390, 535], [390, 844], [535, 390], [844, 390]]) {
    const { ctx, p } = await open(w, { over: LONG }); await p.setViewportSize({ width: x, height: 390 }); await p.waitForTimeout(150); const a = await ta(p); await ctx.close();
    const q = await open(x, { over: LONG }), b = await ta(q.p); await q.ctx.close(); t(w + '→' + x + 'px: 支援経過の内容が隠れない・初めからその幅で開いた時と同じ高さ', !a.cut && a.h === b.h, { a, b });
  }
  { /* 手で広げた欄（右下のつまみは style.height を書く）。広げた 1件目は保つ・中身が収まらなくなれば伸びる・触っていない欄は合わせ直す・打てば前と同じく中身に合う */
    const { ctx, p } = await open(844, { over: LONG }), hs = async () => (await ta(p)).h.split(',').map(Number), set = (i, v) => p.evaluate(([n, x]) => { document.querySelectorAll('#supportList .slog-ta')[n].style.height = x + 'px'; }, [i, v]);
    await set(0, 300); await set(11, 130); const go = async (x) => { await p.setViewportSize({ width: x, height: 844 }); await p.waitForTimeout(150); return [await hs(), (await ta(p)).cut]; };
    const [n, nc] = await go(390), [b, bc] = await go(640), [z] = await go(390); await fire(p, 'beforeprint'); const pr = await hs(); await fire(p, 'afterprint'); const af = await hs();
    await p.locator('#supportList .slog-ta').first().press('End'); await p.keyboard.type('あ'); const ty = await hs(); await ctx.close();
    const q = await open(390, { over: LONG }), f = (await ta(q.p)).h.split(',').map(Number); await q.ctx.close();
    t('手で広げた欄は、幅が変わっても刷っても手の高さを保つ（収まらない時は伸びる・触っていない欄は合わせ直す・打つと中身に合う）', n[0] === 300 && b[0] === 300 && z[0] === 300 && pr[0] === 300 && af.join() === z.join() && !nc && !bc && n[11] >= f[11] && n.slice(1, 11).join() === f.slice(1, 11).join() && ty[0] < 300, { n, b, z, pr, af, ty, f, nc, bc }); }
  { const { ctx, p } = await open(1280, { over: LONG }), a = await ta(p); await p.setViewportSize({ width: 900, height: 800 }); await p.waitForTimeout(150); const b = await ta(p); await fire(p, 'beforeprint'); const c = await ta(p); await ctx.close(); t('641px 以上: 幅が変わっても・刷る時も、支援経過の高さに触らない（前のまま）', a.h === b.h && b.h === c.h, [a, b, c]); }
  if (SHOTS) { const { ctx, p } = await open(390); await p.locator('#medLogList').screenshot({ path: path.join(SHOTS, 'rm-edit-keika-390.png') }); await p.locator('#bfDisList').screenshot({ path: path.join(SHOTS, 'rm-edit-byomei-390.png') }); await ctx.close(); }
} catch (e) { fail++; console.log('  ✗ 途中で止まった: ' + (e && e.stack)); }
await browser.close(); if (srv.close) await srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' 入居者マスタの編集の狭い欄（スマホ）: 成功 ' + pass + '／失敗 ' + fail); process.exit(fail ? 1 : 0);
