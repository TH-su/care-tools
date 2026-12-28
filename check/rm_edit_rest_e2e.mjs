/* check/rm_edit_rest_e2e.mjs — 入居者マスタの編集の画面の残りの狭い欄（ふりがな・薬局・副食・伝達能力・家族・介護度の履歴など）を、スマホの幅だけ、段の中の幅の分け方で収めた形（代表者の決定 2026-12-28 案B。3段だけ1段に1つ）の通し
 *   node check/rm_edit_rest_e2e.mjs [--shots <置き場>] [--sweep]      （部品は check/lib.mjs。--sweep は A を 280〜640px の1px ごとに回す。Playwright が無い所では終了コード 2）
 * 「前の並び」は、resident-master.css の EDRST-BEGIN〜EDRST-END を外して配った同じ画面。確かめること（本物の画面・合成データだけ・送信はすべて横取り）:
 *   A. 280〜640px: 新しく見切れる欄0（入れた字・薄い例文・選ぶ物の一番長い字）・前に見切れていた欄が収まる・前より高くなる段は「基本情報」と、1段に1つにした3段だけ・はみ出し0・重なり0・44px／16px・見た目の順番＝打つ順・対象でない欄は同じ
 *   B. 320px 未満・字200%・字の幅が5% 広い書体: 対象の段の中のはみ出し0・重なり0、画面全体のはみ出しは前の並びより増えない（280px 以上は0）。240px は、対象でない欄が前から右へ出る書体がある（GitHub の書体で 9px・前の並びも同じ量）ので、画面全体は前と比べる
 *   C. 保存で送る中身・副食の形態のボタンの結果・Tab の順が、前の並びと1字も違わない
 *   E. 用法を手で書く欄: 例文が 320〜640px と PC で切れない・手で書いた用法が優先される
 *   F. 前の欄に入る一番長い値（全角・半角・混ざり・選択肢・選択肢に無い前からの値を機械で作る）が、編集の画面の全部の欄で今も入る（280〜640px の1px ごと。残る所は REMAIN の表だけ）・378〜449px は3段だけが1段に1つ
 *   D. 641px 以上と紙は、前の並びと全部の欄の位置・大きさが同じ */
import fs from 'node:fs';
import path from 'node:path';
import { loadPlaywright, startServer } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? process.argv[si + 1] : '', SWEEP = process.argv.includes('--sweep');
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 900))); } };
const ID = 'R04';
const FULL = {
  name: '見本 長左衛門之介', kana: 'みほん ちょうざえもんのすけ', birthDate: '1945-12-28', careLevel: '要介護2', careCertStart: '2025-02-01', careCertEnd: '2026-02-27', copayRate: '1', admissionDate: '2020-10-28', height: '150.5', weight: '51.4', adl: 'B2',
  phone: '000-0000-9999', insuredNo: '0000000001', insurer: '架空県見本市', certDate: '2025-01-20', medicalInsurance: '後期高齢者', disabilityCert: '架空手帳 1級', guardianship: '後見（見本 後見一）', disclosureDate: '2020-10-20',
  hospital: 'みほん内科クリニック', doctor: '見本 医師一', hospitalTel: '000-0000-0501', hospitalFax: '000-0000-0502', emergencyHospital: '架空総合病院', emergencyHospitalTel: '000-0000-0601', visitDay: '第1・第3火曜 午後', pharmacy: 'かくう調剤薬局見本店', pharmacyTel: '000-0000-0701', pharmacyFax: '000-0000-0702', bloodType: 'AB',
  communicateAbility: '具体的要求に限られる', decisionAbility: 'いくらか困難', shortMemory: '問題あり', dementiaExists: '有', bfSaved: true, dementiaType: 'アルツハイマー型', cogScore: 'HDS-R 12/30', preferredName: 'ちょうざえもんさん', commMethod: 'ジェスチャー',
  mealStaple: '軟飯150g', mealSide: '一口大（魚は骨なし）', mealForm: 'きざみ', thickener: '薄め', personality: 'おだやか・話し好き', hobby: '将棋・庭の手入れ', smoking: '過去喫煙', drinking: '時々',
  careLevelHistory: [{ value: '要介護2', certStart: '2023-02-01', certEnd: '2025-01-31', certDate: '2023-01-20', changedAt: '2025-02-02', note: '区分変更の申請による' }, { value: '要支援1', changedAt: '2022-01-02' }],
  family: [{ name: '見本 一郎太', relation: '長男の妻', role: 'KP・金銭管理', address: '架空県見本市みどり台1丁目2-3 見本マンション405', phone: '000-0000-0001', emergency: true, kp: true, contactOrder: '1', contactMethod: '電話', contactTime: '平日の18時以降・土日は終日' }, { name: '架空 花子', relation: '長女', role: '', address: '架空県試験市中央町4-5', phone: '000-0000-0002' }] };
/* 「前は入った一番長い値」が今は入らない事を許す欄と幅（代表者が選んだ 320・390px の見た目か、段の数を変えないと直らない所だけ）。幅は並びが切り替わる所で、書体では変わらない。ここに無い欄・幅は1つも許さない。
   既存値＝選択肢に無い前からの値（「…（既存値）」と出る）・日付の字＝日付として読めず、字のまま出している前からの値 */
const REMAIN = { careLevel: ['既存値', 378, 518], commMethod: ['既存値', 378, 431], disclosureDate: ['日付の字', 378, 409], '履歴 value': ['既存値', 280, 338], '履歴 changedAt': ['日付の字', 280, 356], '履歴 certDate': ['日付の字', 339, 356], '履歴 certStart': ['日付の字', 339, 356], '履歴 certEnd': ['日付の字', 339, 356] };
/* 長い欄が要る幅（箱の幅px） */
const NEED = [['kana1', 230], ['f-birthWareki1', 226], ['pharmacy1', 178], ['mealSide1', 178], ['dementiaType1', 164], ['guardianship1', 160]];
const NONE = { family: [], careLevelHistory: [], kana: '', pharmacy: '', mealSide: '', visitDay: '', guardianship: '', preferredName: '', personality: '', hobby: '' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const css = fs.readFileSync('resident-master.css', 'utf8'), before = css.replace(/\/\* EDRST-BEGIN[\s\S]*?\/\* EDRST-END \*\/\n/, '');
t('見た目の区間（EDRST）が resident-master.css に1つある', before.length < css.length);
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
const SEC = ['.fg-kihon', '.fg-hoken', '.fg-iryo', '.fg-nin', '.fg-shu', '.fg-komyu', '.fg-shoku', '.fg-shiko', '#famList', '#careHistList'];
/* 編集の画面の打つ欄・押す物を全部（DOM の順＝Tab の順）。b＝対象の段・short＝入れた字・薄い例文・選ぶ物の一番長い字が、欄に何px 足りないか */
const read = (p) => p.evaluate((SEC) => {
  const cx = document.createElement('canvas').getContext('2d'), box = (e) => SEC.find((s) => e.closest(s)) || '', seen = {};
  const F = [...document.querySelectorAll('#editBox input,#editBox select,#editBox textarea,#editBox button')].filter((e) => e.getClientRects().length).map((e) => {
    const r = e.getBoundingClientRect(), d = e.dataset, s = getComputedStyle(e), k0 = box(e) + '|' + (d.k || d.fk || d.ck || d.bfsel || d.bftx || d.mk || d.sk || d.pk || d.mside || e.id || e.className || e.type);
    const k = k0 + (seen[k0] = (seen[k0] || 0) + 1), px = (v) => parseFloat(v), tw = (x) => cx.measureText(x).width - (/）$/.test(x) ? 8 : 0); cx.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
    const pad = px(s.paddingLeft) + px(s.paddingRight) + 2 * px(s.borderLeftWidth); let need = 0;
    if (e.tagName === 'SELECT') need = Math.max(...[...e.options].map((o) => tw(o.textContent))) + pad + (/）$/.test([...e.options].map((o) => o.textContent).sort((a, b) => tw(b) - tw(a))[0]) ? 17 : 18);   /* 矢印の分。字が欠け始める幅を画素で測った値 */
    else if (e.type === 'date') need = 122 + pad - 2; else if (/^(text|tel|)$/.test(e.type) && e.tagName === 'INPUT') need = Math.max(tw(e.value), tw(e.placeholder || '')) + pad;
    return { k, b: box(e), tag: e.tagName, type: e.type, w: r.width, h: r.height, l: r.left, t: r.top, r: r.right, bt: r.bottom, fs: px(s.fontSize), av: r.width - pad, tx: e.value + '|' + (e.placeholder || ''), short: Math.max(0, need - r.width - .5) };
  });
  const T = F.filter((f) => f.b), hit = [], bad = [], order = [], cd = document.querySelector('.fg-kihon').closest('.cd'), edge = cd.getBoundingClientRect().right - parseFloat(getComputedStyle(cd).paddingRight);
  T.forEach((a, i) => { if (a.r > edge + .6) bad.push(a.k + ' ' + Math.round(a.r - edge)); T.slice(i + 1).forEach((c) => { if (Math.min(a.r, c.r) - Math.max(a.l, c.l) > .6 && Math.min(a.bt, c.bt) - Math.max(a.t, c.t) > .6) hit.push(a.k + '/' + c.k); });
    const n = T[i + 1]; if (n && n.b === a.b && !/checkbox/.test(a.type + n.type) && !(n.t >= a.bt - 1 || n.l >= a.r - 1)) order.push(a.k + '→' + n.k); });
  for (const e of document.querySelectorAll(SEC.map((s) => s + ' label,' + s + ' .lb,' + s + ' .fam-del,' + s + ' .msa-l').join())) { const g = document.createRange(); g.selectNodeContents(e); for (const x of g.getClientRects()) { if (x.right > edge + .6) bad.push('字 ' + e.textContent.slice(0, 8)); if (!e.matches('.fam-del,.fchk')) for (const c of T) if (Math.min(x.right, c.r) - Math.max(x.left, c.l) > .6 && Math.min(x.bottom, c.bt) - Math.max(x.top, c.t) > 3) hit.push('字 ' + e.textContent.slice(0, 8) + '/' + c.k); } }
  /* 対象の段の中の物は、箱も含めて1つも枠の右へ出ない */
  for (const q of SEC) { const b = document.querySelector(q); for (const e of [b, ...b.querySelectorAll('*')]) if (e.getClientRects().length && e.getBoundingClientRect().right > edge + .6) bad.push('箱 ' + (e.className || e.id || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().right - edge)); }
  const H = Object.fromEntries(SEC.map((s) => [s, document.querySelector(s).getBoundingClientRect().height]));
  const chk = [...document.querySelectorAll('#famList .fchk')].map((e) => e.getBoundingClientRect().height);
  return { F, H, chk, half: (cx.font = '16px ' + getComputedStyle(document.querySelector('[data-k=kana]')).fontFamily, cx.measureText('0').width), hit, bad, order, all: document.querySelector('#editBox').getBoundingClientRect().height, over: Math.max(document.documentElement.scrollWidth, innerWidth) - document.documentElement.clientWidth };
}, SEC);
const part = (m) => !m.hit.length && !m.bad.length && !m.order.length, clean = (m) => part(m) && m.over <= 0;

try {
  console.log('■ A 見切れと高さ（前の並びと比べる）');
  {
    const O = await open(390, { old: true }), N = await open(390), sum = {};
    const ws = SWEEP ? Array.from({ length: 361 }, (_, i) => 280 + i) : [280, 320, 338, 339, 357, 358, 360, 375, 377, 378, 389, 390, 393, 402, 414, 430, 438, 439, 449, 450, 480, 547, 548, 600, 639, 640];
    for (const w of ws) {
      for (const x of [O, N]) await x.p.setViewportSize({ width: w, height: 844 });
      const o = await read(O.p), n = await read(N.p), pair = n.F.map((f, i) => [o.F[i], f]), put = (k, x) => { (sum[k] = sum[k] || []).push(w + 'px ' + x); };
      if (o.F.length !== n.F.length || pair.some(([a, b]) => a.k !== b.k)) put('欄の数と順番が前と同じ', '');
      for (const [a, b] of pair) {
        /* 同じ字・同じ中身の幅なら、見切れ方も同じ（別々に開いた2つの画面で、字の幅の測り方が2px ほど揺れる書体があるので、その差は数えない） */
        if (b.short > 0 && b.short > a.short + .6 && !(a.tx === b.tx && Math.abs(a.av - b.av) < .01)) put('新しく見切れる欄・前より見切れる欄0', b.k + ' ' + Math.round(a.short) + '→' + Math.round(b.short));
        if (!b.b && (Math.abs(a.w - b.w) > .01 || Math.abs(a.h - b.h) > .01)) put('対象でない欄は同じ大きさ', b.k);
        if (b.b && !/checkbox/.test(b.type) && (b.h < 43.9 || b.w < 43.9 || (b.tag !== 'BUTTON' && b.fs < 16))) put('押す物・打つ欄は44px 以上、打つ字は16px 以上', b.k + ' ' + b.w + 'x' + b.h + ' ' + b.fs);
      }
      if (n.chk.length !== 4 || n.chk.some((h) => h < 44)) put('押す物・打つ欄は44px 以上、打つ字は16px 以上', '連絡先の区分');
      const cut = n.F.filter((f) => f.b && f.short > 0).map((f) => f.k + ' ' + Math.round(f.short));
      /* 数字が目立って広い書体（DejaVu など・16px で 9.6px 超。スマホ・GitHub の書体は 9px 前後）では、320px で電話番号が前から入らない。その書体の時だけ「前の並びでも同じだけ足りない欄」を許し、代わりに欄の幅そのもの（下の NEED）を書体に関わらず見る */
      const far = n.half > 9.6, cut2 = cut.filter((x, i) => { const k = n.F.filter((f) => f.b && f.short > 0)[i].k, a = pair.find(([, b]) => b.k === k); return !(far && a[0].short >= a[1].short - .1); });
      if (w >= 390 && cut2.length) put('390px 以上: 対象の段の見切れ0', cut2); if (w >= 320 && w < 378 && cut2.length) put('320〜377px: 対象の段の見切れ0', cut2);
      if (w >= 390 || (w >= 320 && w < 378)) for (const [k, px] of NEED) { const f = n.F.find((x) => x.b && x.k.endsWith('|' + k)); if (!f || f.w < px) put('長い欄の幅（px）が、書体に関わらず足りている', k + ' ' + (f && f.w)); }
      for (const s of SEC) { const d = n.H[s] - o.H[s], lim = s === '.fg-kihon' && (w >= 378 && w <= 529 || w >= 548) || /iryo|shu$/.test(s) && w >= 378 && w <= 449 ? 80 : /List/.test(s) && w < 358 ? (s === '#famList' ? (w < 316 ? 130 : 60) : 0) : .6; if (d > lim) put('前より高くなる段は、基本情報の1段（378〜529px・548px〜）・1段に1つにした3段（378〜449px）・連絡の順番と方法を1つずつにする家族（358px 未満）だけ', s + ' +' + Math.round(d)); }
      if (!clean(n)) put('はみ出し0・重なり0・見た目の順番＝打つ順', JSON.stringify([n.hit.slice(0, 3), n.bad.slice(0, 3), n.order.slice(0, 3), n.over]));
      if ([320, 360, 375, 390, 414, 480, 640].includes(w)) { const c = (m) => m.F.filter((f) => f.b && f.short > 0).length, h = (m) => Math.round(SEC.reduce((a, s) => a + m.H[s], 0)); if (c(o) ? (n.half > 9.6 ? c(n) > c(o) : c(n) >= c(o)) : c(n)) put('見切れが前より少ない（前も0なら0のまま）', c(o) + '→' + c(n)); console.log('    ' + w + 'px 見切れ ' + c(o) + '→' + c(n) + '・段の高さの計 ' + h(o) + '→' + h(n) + '・編集の画面の全体 ' + Math.round(o.all) + '→' + Math.round(n.all)); }
    }
    for (const k of ['欄の数と順番が前と同じ', '新しく見切れる欄・前より見切れる欄0', '390px 以上: 対象の段の見切れ0', '320〜377px: 対象の段の見切れ0', '長い欄の幅（px）が、書体に関わらず足りている', '見切れが前より少ない（前も0なら0のまま）', '対象でない欄は同じ大きさ', '押す物・打つ欄は44px 以上、打つ字は16px 以上', 'はみ出し0・重なり0・見た目の順番＝打つ順', '前より高くなる段は、基本情報の1段（378〜529px・548px〜）・1段に1つにした3段（378〜449px）・連絡の順番と方法を1つずつにする家族（358px 未満）だけ']) t(ws.length + '通りの幅: ' + k, !sum[k], sum[k] && [sum[k].length, ...sum[k].slice(0, 6), sum[k].at(-1)]);
    t('画面のエラー・CSP の違反 0', !O.errs.length && !N.errs.length, N.errs); await O.ctx.close(); await N.ctx.close();
  }
  console.log('■ F 前の欄に入る一番長い値が、今も入るか（編集の画面の打つ欄・選ぶ物の全部・280〜640px の1px ごと）');
  {
    /* 比べる値は、手で選ばず、前の欄の幅から機械で作る: 全角だけ・半角だけ・全角と半角の混ざり・選択肢の1つずつ・選択肢に無い前からの値。1つでも入らなくなれば落ちる */
    const cap = (p) => p.evaluate(() => { const cx = document.createElement('canvas').getContext('2d');
      return [...document.querySelectorAll('#editBox input,#editBox select')].filter((e) => e.getClientRects().length && !/checkbox|radio|hidden/.test(e.type)).map((e) => { const s = getComputedStyle(e), d = e.dataset, sel = e.tagName === 'SELECT'; cx.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
        const tw = (x) => cx.measureText(x).width - (/）$/.test(x) ? 8 : 0);
        return { k: (d.fk ? '家族 ' : d.ck ? '履歴 ' : '') + (d.k || d.fk || d.ck || d.bfsel || d.bftx || d.mk || d.sk || d.pk || e.id || e.className || e.type), sel, date: e.type === 'date', add: sel && !!(d.k || d.ck), full: tw('漢'), half: tw('0'), ext: tw('（既存値）'),
          a: e.getBoundingClientRect().width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - 2 * parseFloat(s.borderLeftWidth) - (sel ? 18 : 0), opts: sel ? [...e.options].map((o) => [o.textContent, tw(o.textContent)]) : [] }; }); });
    const O = await open(390, { old: true }), N = await open(390), lost = {}, left = {}, n = new Set(); let made = 0;
    for (let w = 280; w <= 640; w++) {
      for (const x of [O, N]) await x.p.setViewportSize({ width: w, height: 844 });
      const a = await cap(O.p), b = await cap(N.p);
      if (a.length !== b.length || a.some((x, i) => x.k !== b[i].k)) { (lost['欄の数と順番'] = lost['欄の数と順番'] || []).push(w); continue; }
      a.forEach((o, i) => { const c = Math.floor(o.a / o.full), V = o.sel ? [...o.opts] : [['全角' + c + '字', c * o.full], ['半角', Math.floor(o.a / o.half) * o.half], ['混ざり', c * o.full + Math.floor((o.a - c * o.full) / o.half) * o.half]], e = Math.floor((o.a - o.ext) / o.full); n.add(o.k);
        if (o.add && e > 0) V.push(['既存値（' + e + '字）', e * o.full + o.ext]);
        for (const [v, x] of V) { if (!(x > 0 && x <= o.a)) continue; made++; if (x <= b[i].a + .5) continue;
          const kind = /^既存値/.test(v) ? '既存値' : o.date ? '日付の字' : '', q = REMAIN[o.k], ok = q && q[0] === kind && w >= q[1] && w <= q[2], to = ok ? left : lost, key = o.k + ' ' + (kind || v); (to[key] = to[key] || new Set()).add(w); } });
    }
    const show = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => { const l = [...v]; return [k, l[0] + '〜' + l.at(-1) + 'px（' + l.length + '通り）']; }));
    console.log('    残る所（選んだ見た目か、段の数を変えないと直らない）: ' + JSON.stringify(show(left)));
    t(n.size + '種類の欄・機械で作った値 のべ' + made + '個: 前は入ったのに入らなくなる値0（上の残る所を除く）', !Object.keys(lost).length && n.size > 60 && made > 60000, show(lost));
    const PAIR = [['mealStaple', 'mealSide'], ['visitDay', 'pharmacy'], ['dementiaType', 'cogScore'], ['personality', 'hobby']], one = [];
    for (let w = 378; w <= 460; w++) { await N.p.setViewportSize({ width: w, height: 844 });
      const got = await N.p.evaluate((P) => P.map(([a, b]) => { const f = (k) => document.querySelector('#editBox [data-k=' + k + ']').getBoundingClientRect(), x = f(a), y = f(b); return y.top >= x.bottom && Math.abs(x.width - y.width) < 1 ? 1 : 0; }).join(''), PAIR); if (got !== (w <= 449 ? '1110' : '0000')) one.push(w + ' ' + got); }
    t('378〜449px は、主食と副食・診療曜日と薬局・認知症の種類と HDS-R だけが1段に1つ（性格と趣味は並んだまま・450px からは3段も並ぶ）', !one.length, one.slice(0, 5));
    await O.ctx.close(); await N.ctx.close();
  }
  console.log('■ E 用法を手で書く欄の例文と見出し（2026-12-28 本人指示）');
  { const { ctx, p } = await open(390), bad = [], ws = [...(SWEEP ? Array.from({ length: 321 }, (_, i) => 320 + i) : [320, 360, 375, 390, 414, 480, 640]), 641, 768, 1280]; let tx;
    for (const w of ws) { await p.setViewportSize({ width: w, height: 844 });
      const m = await p.evaluate(() => { const e = document.querySelector('#mpkFree'), l = document.querySelector('label[for=mpkFree]'), s = getComputedStyle(e), cx = document.createElement('canvas').getContext('2d'), b = l.closest('.mpk-f').getBoundingClientRect(), g = document.createRange(), r = e.getBoundingClientRect(); cx.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily; g.selectNodeContents(l);
        return { l: l.textContent, ph: e.placeholder, left: r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - 2 - cx.measureText(e.placeholder).width, out: [...g.getClientRects()].some((x) => x.right > b.right + .5 || x.bottom > r.top + 1), h: r.height }; });
      tx = m; if (m.left < 0 || m.out || m.h < 44) bad.push([w, Math.round(m.left), m.out, m.h]); }
    t(ws.length + '通りの幅（320〜640px と PC）: 例文が切れない・見出しがはみ出さず欄に重ならない', !bad.length, bad.slice(0, 5));
    t('例文は短く、「入れた時はこちらを使います」は見出しにある', tx.ph === '例 1錠 週1回 起床時' && tx.l === '用法を手で書く（週1回・隔日・食間など。入れた時はこちらを使います）', tx);
    await p.fill('#mpkName', '架空錠5mg'); await p.click('[data-mpk-dose="1"]'); await p.click('[data-mpk-slot="朝"]'); await p.fill('#mpkFree', '1錠 週1回 起床時'); const v = await p.locator('#mpkPreview').textContent();
    t('手で書いた用法を入れると、選んだ1回量と時間帯より優先される（見出しの文のとおり）', v.includes('架空錠5mg 1錠 週1回 起床時') && !/分1|朝食/.test(v), v); await ctx.close(); }
  console.log('■ B 320px 未満・字200%・字の幅が広い書体');
  for (const [w, zoom, wide] of [[240, 0, 0], [280, 0, 0], [300, 0, 0], [320, 1, 0], [375, 1, 0], [384, 1, 0], [390, 1, 0], [414, 1, 0], [600, 1, 0], [320, 0, 1], [360, 0, 1], [390, 0, 1], [640, 0, 1], [320, 1, 1]]) {
    const M = [], nm = w + 'px' + (zoom ? ' 字200%' : '') + (wide ? ' 字の幅+5%' : '');
    for (const old of [true, false]) { const { ctx, p } = await open(w, { old, zoom }); if (wide) await p.addStyleTag({ content: '#editBox *{letter-spacing:.05em !important}' }); M.push(await read(p)); await ctx.close(); }
    const [o, m] = M;
    t(nm + ': 対象の段の中のはみ出し0・重なり0・順番が同じ', part(m), { hit: m.hit.slice(0, 5), bad: m.bad.slice(0, 5), order: m.order });
    t(nm + ': 画面全体のはみ出しは前より増えない' + (w >= 280 ? '・0' : ''), m.over <= o.over && (w < 280 || m.over <= 0), { 前: o.over, 後: m.over });
  }
  console.log('■ C 保存で送る中身と Tab の順');
  const first = (p, s) => p.locator(s).first(), last = (p, s) => p.locator(s).last(), k = (p, n) => p.locator('#editBox [data-k=' + n + ']');
  const ACT = {
    'そのまま保存': async () => {},
    '足す': async (p) => { await p.click('#famAdd'); await last(p, '#famList [data-fk=name]').fill('試験 追加子'); await last(p, '#famList [data-fk=contactOrder]').selectOption('2'); await last(p, '#famList [data-fk=contactMethod]').selectOption({ index: 1 }); await last(p, '#famList [data-fk=emergency]').check(); await p.click('#careHistAdd'); await p.locator('#careHistList [data-ck=note]').last().fill('足した架空の備考'); await last(p, '#careHistList [data-ck=changedAt]').fill('2025-12-01'); },
    '消す': async (p) => { for (const s of ['[data-del]', '[data-chdel]']) if (await p.locator(s).count()) await first(p, s).click(); },
    '直す': async (p) => { await k(p, 'kana').fill(' みほん ちょうざ '); await p.locator('#f-birthWareki').fill('昭和15.1.1'); await p.locator('#f-birthWareki').blur(); await k(p, 'careLevel').selectOption('要介護3'); await k(p, 'visitDay').fill('毎週水曜 14時'); await k(p, 'pharmacy').fill('直した架空薬局'); await k(p, 'guardianship').fill('保佐（試験 後見二）'); await p.locator('[data-bfsel=communicateAbility]').selectOption('伝えられる'); await p.locator('[data-bfsel=decisionAbility]').selectOption('見守りが必要'); await k(p, 'dementiaType').selectOption('混合型'); await k(p, 'hobby').fill('架空の趣味'); if (await p.locator('#famList .fam-row').count()) { await first(p, '#famList [data-fk=kp]').click(); await first(p, '#famList [data-fk=contactMethod]').selectOption(''); await first(p, '#famList [data-fk=phone]').fill('000-0000-0009'); await first(p, '#careHistList [data-ck=value]').selectOption('要介護1'); await first(p, '#careHistList [data-ck=certEnd]').fill('2025-01-30'); } },
    '空にする': async (p) => { for (const n of ['kana', 'guardianship', 'visitDay', 'pharmacy', 'cogScore', 'preferredName', 'mealStaple', 'mealSide', 'personality', 'hobby', 'disclosureDate']) await k(p, n).fill(''); for (const n of ['dementiaType', 'commMethod', 'careLevel']) await k(p, n).selectOption({ index: 0 }); if (await p.locator('#famList .fam-row').count()) for (const n of ['role', 'phone', 'contactTime']) await first(p, '#famList [data-fk=' + n + ']').fill(''); },
  };
  for (const m of ['常食', '一口大', '刻み', 'ミキサー']) ACT['副食の形態「' + m + '」を押す'] = async (p) => { await p.click('.msa-b[data-mside=' + m + ']'); };
  ACT['足す→直す→刻み→消す→空にする'] = async (p) => { for (const n of ['足す', '直す', '副食の形態「刻み」を押す', '消す', '空にする']) await ACT[n](p); };
  for (const w of [320, 390, 640]) for (const [nm, over] of [['全部埋まった方', FULL], ['記録の無い方', NONE]]) for (const a of Object.keys(ACT)) {
    const R = [];
    for (const old of [true, false]) {
      const { ctx, p, sent, errs } = await open(w, { old, over }); await ACT[a](p);
      const n = await p.evaluate(() => [document.querySelector('#famList').children.length, document.querySelector('#careHistList').children.length, document.querySelector('[data-k=mealSide]').value, document.querySelector('#msaWarn').textContent]);
      await p.click('#saveBtn'); for (let i = 0; i < 60 && !sent.length; i++) await p.waitForTimeout(50);
      R.push({ s: JSON.stringify(sent), n: JSON.stringify(n), c: sent.length, errs }); await ctx.close();
    }
    t(w + 'px ' + nm + '・' + a + ': 送る中身・行の数・副食の字と知らせが1字も違わない', R[1].c === 1 && R[0].s === R[1].s && R[0].n === R[1].n && !R[1].errs.length, { 数: R.map((r) => r.c), 行: R.map((r) => r.n), 長さ: R.map((r) => r.s.length), e: R[1].errs });
  }
  for (const w of [320, 390, 640]) {
    const R = [];
    for (const old of [true, false]) { const { ctx, p } = await open(w, { old }), o = [];
      await k(p, 'name').focus(); for (let i = 0; i < 400; i++) { const x = await p.evaluate(() => { const e = document.activeElement, d = e.dataset; return e.closest('#editBox') ? e.tagName + (d.k || d.fk || d.ck || d.bfsel || d.bftx || d.mk || d.sk || d.pk || d.mside || e.id || e.className || e.type) : ''; }); if (!x) break; o.push(x); await p.keyboard.press('Tab'); }
      R.push(o.join(' ')); await ctx.close(); }
    t(w + 'px: 編集の画面を頭から終わりまで Tab で通した順が前と同じ', R[0] === R[1] && /kana.*contactOrder.*pharmacy.*刻み.*hobby/.test(R[1]), R[1].slice(0, 300));
  }
  console.log('■ D 広い幅と紙');
  const geo = (p) => p.evaluate(() => JSON.stringify([...document.querySelectorAll('#sc-edit *')].map((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return [r.x, r.y, r.width, r.height, s.fontSize, s.borderTopWidth, s.borderTopColor, s.paddingTop, s.paddingLeft, s.display]; })));
  for (const w of [641, 700, 899, 1280]) { const G = []; for (const old of [true, false]) { const { ctx, p } = await open(w, { old }); G.push(await geo(p)); await p.emulateMedia({ media: 'print' }); G.push(await geo(p)); await ctx.close(); } t(w + 'px: 画面も紙も前の並びと同じ', G[0] === G[2] && G[1] === G[3] && G[0].length > 1000); }
  { const G = []; for (const old of [true, false]) { const { ctx, p } = await open(390, { old }); await p.emulateMedia({ media: 'print' }); G.push(await geo(p)); await ctx.close(); } t('390px の紙: 前の並びと同じ', G[0] === G[1]); }
  if (SHOTS) for (const w of [320, 390]) { const { ctx, p } = await open(w); for (const [s, n] of [['.fg-kihon', 'kihon'], ['#famList', 'kazoku'], ['.fg-shoku', 'shoku']]) await p.locator(s).screenshot({ path: path.join(SHOTS, 'rm-edit-' + n + '-' + w + '.png') }); await ctx.close(); }
} catch (e) { fail++; console.log('  ✗ 途中で止まった: ' + (e && e.stack)); }
await browser.close(); if (srv.close) await srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' 入居者マスタの編集の残りの狭い欄（スマホ）: 成功 ' + pass + '／失敗 ' + fail); process.exit(fail ? 1 : 0);
