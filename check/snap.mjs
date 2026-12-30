/* check/snap.mjs — 全画面のスクリーンショットと印刷の採寸を撮る（2026-10-04 新設）
 *
 *   node check/snap.mjs --out check/out/head [--dir .] [--pages a.html,b.html] [--hide-report]
 *
 * 撮るもの（画面ごと）:
 *   <画面>.pc.png     … PC（幅1280）全体
 *   <画面>.ph100.png  … iPhone（幅390・表示100%）全体
 *   <画面>.ph200.png  … iPhone・表示200%（CSS幅195）全体
 *   <画面>.print.png  … 印刷の見た目（@media print を当てた画面）全体
 *   <画面>.pdf        … 印刷の PDF（ページ数を metrics.json に残す）
 *   metrics.json      … 横はみ出し（scrollWidth − 画面幅）・印刷ページ数・画面のエラー数
 *
 * 架空データ専用。接続先が無い状態（＝公開リポジトリをそのまま開いた状態）で撮る。本番の接続先は読まない。
 * 時計は固定（lib.FIXED_TIME）。--hide-report は「不具合を報告」ボタンと右上のアプリ切替の丸（su-appnav）を消して撮る（ボタンと丸以外の画素一致を確かめる時）。
 *
 * --repeat N（既定 1）: 各表示を新しいブラウザで N 回撮り、いちばん多かった絵を残す（揺れの確かめ・run.mjs が違いの出た画面だけに使う）。
 *   画面全体を撮る時だけ、入力欄・選択欄の文字の描き方がまれに入れ替わることがある（2026-10-04 実測: 貼り薬カレンダーの iPhone 幅で約1割）。
 *   どの絵が何回出たかは metrics.json の wobble に残す。
 * --merge: 出力先の metrics.json を消さず、撮った画面の分だけ書き換える（一部の画面の撮り直し用）。
 *
 * 縦に長すぎる画面（2026-11-17 追加）: 絵が1億画素を超える時と1枚で撮れない時（Unable to capture screenshot）は、上から CSS 1024px ずつ区切って
 *   <画面>.<表示>.t01.png・t02.png… と区切りごとの別の絵で残す（下の fullShot）。区切りの数と高さは metrics.json の tiles に残す。
 *   揺れの多数決は区切りごとに行う。比べ方は compare.mjs（区切りごとに比べ、画面・表示ごとに1行にまとめる）。
 *
 * 帳票の紙（2026-10-26 追加）: check/fixtures/<画面名>.mjs がある画面は、架空の入居者を読ませて帳票の紙も撮る。
 *   <画面>__<帳票>.print.png … その帳票を印刷する時の見た目（印刷部品 SUPrint で準備した状態）
 *   metrics.json の sheets   … 帳票ごとの印刷ページ数・エラー
 *   接続先が無い画面だけを撮ると帳票は空のままで、直した場所そのものを比べられないため（試験 B で判明）。
 *   通信は撮影の間だけ横取りして決まった応答を返す（ネットへは出ない）。画面のコードは変えない。
 *   材料は道具の側（この snap.mjs の隣）から読む＝直す前（base）も直した後と同じ架空データで撮る。
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadPlaywright, listPages, parseArgs, startServer, pdfPages, ensureDir, writeJson, FIXED_TIME } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const repoDir = path.resolve(args.dir || '.');
const outDir = ensureDir(path.resolve(args.out || 'check/out/head'));
const pages = args.pages ? String(args.pages).split(',').map((s) => s.trim()).filter(Boolean) : listPages(repoDir);
const hideReport = args['hide-report'] === 'true';
const SETTLE_MS = Number(args.settle || 2500);
const REPEAT = Math.max(1, Math.min(9, Number(args.repeat || 1) || 1));
const MERGE = args.merge === 'true';

const { chromium } = loadPlaywright();
const srv = await startServer(repoDir);
/* 文字の位置を画素の格子に揃えて描く（--disable-font-subpixel-positioning）。
   揃えないと、入力欄・選択欄の文字が撮るたびに1画素未満ずれて描かれることがあり、目に見えない違いで比較が赤くなっていた
   （2026-10-04 実測: 貼り薬カレンダーの iPhone 幅で 30回中1回、CI では約半分。揃えると 30回とも同じ絵）。直す前・後とも同じ設定で撮る
   描き直す時は、変わった所だけでなく区画ごと全部描き直す（--disable-partial-raster）。
   ブラウザを新しい版（撮影の道具 1.66.0・Chromium 160）にしてから、変わった所だけを描き直すと角の丸い部品の弧の端の色が
   撮るたびに3段ずつ揺れ、シフト作成の見出しの「← メニュー」「使い方」で画素の見比べが落ちていた
   （2026-12-16 実測: GitHub の機械で 80回中6回。全部描き直すと 80回とも同じ絵で、多いほうの絵と同じ色。位置・幅は揺れた絵も同じ）。 */
const browser = await chromium.launch({ args: ['--disable-font-subpixel-positioning', '--disable-partial-raster'] });
const prev = MERGE ? readJsonSafe(path.join(outDir, 'metrics.json')) : null;
const metrics = (prev && prev.pages) || {};
const sheetMetrics = (prev && prev.sheets) || {};
function readJsonSafe(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
/* いちばん多かった絵を選ぶ。同数なら先に撮れた方 */
function majority(bufs) {
  const cnt = new Map();
  for (const b of bufs) { const k = crypto.createHash('md5').update(b).digest('hex'); const e = cnt.get(k) || { n: 0, b }; e.n++; cnt.set(k, e); }
  let best = null; for (const e of cnt.values()) if (!best || e.n > best.n) best = e;
  return { buf: best.b, kinds: cnt.size, top: best.n };
}

const VIEWS = [
  { key: 'pc', viewport: { width: 1280, height: 900 }, scale: 1, mobile: false },
  { key: 'ph100', viewport: { width: 390, height: 844 }, scale: 2, mobile: true },
  { key: 'ph200', viewport: { width: 195, height: 422 }, scale: 4, mobile: true },
];

/* 画面全体を撮る。ふだんは1枚（{ one: 絵 }）。次のどちらかの時は、上から CSS で TILE_CSS ずつ区切って撮り、
   区切りごとの別の絵（{ tiles: [絵…] }）として返す。区切りの位置は毎回同じ（直す前と後で同じ所を比べる）。つないで1枚にはしない（canvas に載らない大きさのため）。
   (1) 撮る前に測った絵の画素の数（幅×高さ×倍率²）が MAX_SHOT_PX を超える時は、最初から区切る（直す前と後で同じ snap.mjs が同じ判定をする）。
       上限の理由（2026-11-17 実測・手元の Chromium）: 使い方の画面の iPhone 200%（1512×340,932＝約5.2億画素）は断られずに撮れたが、
       171,959 行目（約2.6億画素）から下が白紙で、深い所を変えても同じ絵になっていた。白紙の始まりより十分下の1億画素に置く。
   (2) 1枚撮りが断られた時（Unable to capture screenshot・同じ画面の 87,308px で起きた）。ほかの例外はそのまま投げる＝今までどおり「撮影に失敗」 */
const TILE_CSS = 1024;
const MAX_SHOT_PX = 100e6;
async function fullShot(p, scale) {
  const opt = { animations: 'disabled', caret: 'hide' };
  const sz = await p.evaluate(() => ({
    w: Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0, window.innerWidth),
    h: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0, window.innerHeight),
  }));
  if (Math.round(sz.w * scale) * Math.round(sz.h * scale) <= MAX_SHOT_PX) {
    try { return { one: await p.screenshot(Object.assign({ fullPage: true }, opt)) }; }
    catch (e) { if (!/Unable to capture screenshot/.test(String(e && e.message))) throw e; }
  }
  const tiles = [];
  for (let y = 0; y < sz.h; y += TILE_CSS) {
    tiles.push(await p.screenshot(Object.assign({ fullPage: true, clip: { x: 0, y, width: sz.w, height: Math.min(TILE_CSS, sz.h - y) } }, opt)));
  }
  return { tiles };
}
/* 撮った絵（1枚か区切り）を、揺れの多数決をして書く。多数決は区切りごと（区切りの数が回によって違えば、多かった撮り方の回だけで決める）。
   書く前に、同じ画面・表示の別の撮り方の絵（1枚・余った区切り）を消す（--merge で撮り直した時に古い絵が混ざらないように）。
   返す値: { kinds, top, shape, tiles } … kinds>1 なら揺れあり。tiles は区切りの数（1枚なら 0） */
const tileName = (stem, i) => `${stem}.t${String(i + 1).padStart(2, '0')}.png`;
function writeShots(stem, list) {
  const dir = path.dirname(stem), base = path.basename(stem);
  for (const f of fs.readdirSync(dir)) {
    if (f === base + '.png' || (f.startsWith(base + '.t') && /^\.t\d+\.png$/.test(f.slice(base.length)))) fs.unlinkSync(path.join(dir, f));
  }
  const shapeOf = (s) => (s.tiles ? 'tiles:' + s.tiles.length : 'one');
  const byShape = new Map();
  for (const s of list) { const k = shapeOf(s); if (!byShape.has(k)) byShape.set(k, []); byShape.get(k).push(s); }
  let shape = null; for (const [k, a] of byShape) if (!shape || a.length > byShape.get(shape).length) shape = k;
  const use = byShape.get(shape);
  const note = [];
  if (byShape.size > 1) note.push(`撮り方が${byShape.size}通り（多かった撮り方 ${use.length}回で決めた）`);
  if (shape === 'one') {
    const pick = majority(use.map((s) => s.one));
    fs.writeFileSync(stem + '.png', pick.buf);
    if (pick.kinds > 1) note.push(`${pick.kinds}通りの絵・多数派 ${pick.top}回`);
    return { note, tiles: 0 };
  }
  const n = use[0].tiles.length;
  const wob = [];
  for (let i = 0; i < n; i++) {
    const pick = majority(use.map((s) => s.tiles[i]));
    fs.writeFileSync(tileName(stem, i), pick.buf);
    if (pick.kinds > 1) wob.push(`t${String(i + 1).padStart(2, '0')} ${pick.kinds}通り・多数派 ${pick.top}回`);
  }
  if (wob.length) note.push('区切りごと: ' + wob.join('、'));
  return { note, tiles: n };
}

async function open(context, page, file) {
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 160)));
  p.on('dialog', (d) => d.dismiss().catch(() => {}));
  await p.clock.setFixedTime(FIXED_TIME);
  if (hideReport) await p.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style'); st.textContent = '.sur-fab,.sur-dlg,.su-apn,.su-apn-panel{display:none!important}'; document.head.appendChild(st);
    });
  });
  await p.goto(srv.url + '/' + file, { waitUntil: 'load', timeout: 30000 }).catch((e) => errors.push('開けない: ' + e.message));
  await p.waitForTimeout(SETTLE_MS);
  /* CSP が style-src 'self' だけの画面（未送信の一覧など）では上の差し込みが効かないので、アプリ切替の丸は要素への直接の指定でも消す（2026-12-26） */
  if (hideReport) await p.evaluate(() => document.querySelectorAll('.su-apn,.su-apn-panel').forEach((n) => n.style.setProperty('display', 'none', 'important'))).catch(() => {});
  /* 撮影の揺れを抑える: 見えていない所の並びの計算を後にする指定（content-visibility: auto）を、撮る時だけ外す。
     付いたままだと、見えていない節は仮の高さで置かれ、撮る瞬間に並べ終わっているかで画面の高さが回ごとに変わる
     （使い方の画面で、直す前・後とも12回中4回ほど高さが違った・2026-12-30 実測）。CSP で直書きの style を禁じる画面でも効くよう、要素への直接の指定で外す。
     画面のファイルは変えない（職員の画面の速さはそのまま）。外した後に並び直すのを1回待つ */
  await p.evaluate(() => {
    let n = 0;
    document.querySelectorAll('body *').forEach((e) => { if (getComputedStyle(e).contentVisibility === 'auto') { e.style.setProperty('content-visibility', 'visible', 'important'); n++; } });
    /* 並び直しを待つのは長くて1秒（描く番が来ない時に、撮影を止めたままにしない） */
    return n ? Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise((r) => setTimeout(r, 1000))]) : null;
  }).catch(() => {});
  /* 後から読む絵（loading="lazy"）も、撮る時だけ先に読み込む。撮る時は画面を動かさないので、付いたままだと見えていない絵は読み込まれず、
     空の枠で撮られていた（使い方の画面の説明の絵・絵を差し替えても壊しても見比べが気付かなかった・2026-12-30）。
     読み終わり（読めなかった絵は失敗で終わり）と絵の展開を待つのは、全部で長くて8秒。画面のファイルは変えない */
  await p.evaluate(() => {
    const list = [...document.querySelectorAll('img[loading="lazy"]')];
    if (!list.length) return null;
    list.forEach((im) => { im.loading = 'eager'; });
    const one = (im) => (im.complete ? Promise.resolve() : new Promise((r) => { im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }); }))
      .then(() => (im.decode ? im.decode().catch(() => {}) : null));
    /* 待ち終えた時に、読み終わっていない絵と読めなかった絵の数を返す（黙って空の枠で撮らないため） */
    const count = () => ({ wait: list.filter((im) => !im.complete).length, bad: list.filter((im) => im.complete && im.naturalWidth === 0).length });
    return Promise.race([Promise.all(list.map(one)), new Promise((r) => setTimeout(r, 8000))]).then(count);
  }).then((c) => {
    if (c && c.wait) errors.push('撮影: 絵 ' + c.wait + '枚が読み終わらないまま（8秒待った）');   /* 「撮影: 」で始まる＝この画面の撮影を失敗にする（回ごとに違う絵で比べない） */
    if (c && c.bad) errors.push('絵: ' + c.bad + '枚が読めなかった');                              /* 壊れた絵・無い絵。画面のエラーとして残り、直す前より増えたら結果に出る */
  }).catch(() => {});
  /* 撮影の揺れを抑える: フォントの読み込みを待つ・入力欄のフォーカス（カーソル・枠）を外す */
  await p.evaluate(() => Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise((r) => setTimeout(r, 3000))])
    .then(() => { try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) { /* 何もしない */ } })).catch(() => {});
  await p.waitForTimeout(200);
  return { p, errors };
}

for (const file of pages) {
  const name = file.replace(/\.html$/, '');
  const m = { errors: {} };
  for (const v of VIEWS) {
    const shots = { main: [], print: [] };
    let errors = [];
    for (let r = 0; r < REPEAT; r++) {
      const context = await browser.newContext({ viewport: v.viewport, deviceScaleFactor: v.scale, isMobile: v.mobile, hasTouch: v.mobile, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
      const o = await open(context, null, file);
      const p = o.p;
      if (r === 0) errors = o.errors;
      try {
        if (r === 0) {
          const w = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body ? document.body.scrollWidth : 0 }));
          m[v.key] = { overflowPx: Math.max(0, Math.max(w.sw, w.bw) - w.iw) };
        }
        shots.main.push(await fullShot(p, v.scale));
        if (v.key === 'pc') {
          await p.emulateMedia({ media: 'print' });
          await p.waitForTimeout(300);
          shots.print.push(await fullShot(p, v.scale));
          if (r === 0) {
            const pdf = path.join(outDir, `${name}.pdf`);
            try {
              await p.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
              m.printPages = pdfPages(pdf);
            } catch (e) { m.printPages = null; errors.push('PDF: ' + e.message); }
          }
        }
      } catch (e) { errors.push('撮影: ' + e.message); }
      await context.close();
    }
    for (const [kind, key] of [['main', v.key], ['print', 'print']]) {
      if (!shots[kind].length) continue;
      const w = writeShots(path.join(outDir, `${name}.${key}`), shots[kind]);
      if (w.note.length) { m.wobble = m.wobble || {}; m.wobble[key] = `${REPEAT}回中 ` + w.note.join('・'); }
      if (w.tiles) { m.tiles = m.tiles || {}; m.tiles[key] = { count: w.tiles, cssHeight: TILE_CSS }; }
    }
    m.errors[v.key] = errors;
  }
  metrics[file] = m;
  const ov = VIEWS.map((v) => `${v.key}=${m[v.key] ? m[v.key].overflowPx : '?'}`).join(' ');
  console.log(`${file}: 横はみ出し ${ov} / 印刷 ${m.printPages == null ? '?' : m.printPages}ページ` + (Object.values(m.errors).some((a) => a.length) ? ' / 画面のエラーあり' : ''));

  const fx = await loadFixture(name);
  if (fx) for (const sh of fx.sheets) await shootSheet(file, name, fx, sh);
}

/* 帳票の材料（check/fixtures/<画面名>.mjs）。無ければ null＝帳票は撮らない */
async function loadFixture(name) {
  const f = new URL(`./fixtures/${name}.mjs`, import.meta.url);
  if (!fs.existsSync(f)) return null;
  return import(f.href);
}

/* 撮っている木（--dir）の材料に、その帳票の key があるか。読めない時は null（compare.mjs は新しいとは言わない） */
async function fixtureInDir(name, key) {
  const f = path.join(repoDir, 'check', 'fixtures', `${name}.mjs`);
  if (!fs.existsSync(f)) return false;
  try {
    const mod = await import(pathToFileURL(f).href);
    return Array.isArray(mod.sheets) && mod.sheets.some((x) => x && x.key === key);
  } catch (e) { return null; }
}

/* 架空データを読ませて帳票を出し、印刷部品で準備した状態の紙を撮る（PC 幅だけ） */
async function shootSheet(file, name, fx, sh) {
  const key = `${name}__${sh.key}`;
  /* inDir: 撮っている木（--dir）の check/fixtures にもこの帳票の材料があるか。材料は道具の側から読むので、
     同じ PR で足した帳票は直す前にも「撮ろうとして撮れなかった」記録になる。compare.mjs はこれで「新しい帳票」と「直す前を撮れなかった」を分ける（2026-11-17） */
  const m = { file, sheet: sh.key, errors: [], inDir: await fixtureInDir(name, sh.key) };
  const shots = [];
  for (let r = 0; r < REPEAT; r++) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
    await context.route(fx.match, (route) => {
      let body = {};
      try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求は空で答える */ }
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(fx.respond(body)) });
    });
    /* 材料が足した通信の横取り（例: ログインの確かめに答える Supabase の架空の応答・2026-10-29）。材料に無ければ何もしない */
    for (const rt of (fx.routes || [])) await context.route(rt.match, rt.handle);
    await context.addInitScript((st) => { try { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); } catch (e) { /* 保存できない時は空の帳票になり、下の ready 待ちで失敗が分かる */ } }, fx.storage);
    const o = await open(context, null, file);
    const p = o.p;
    try {
      if (sh.prepare) {
        /* 材料が紙の組み方を決める帳票（印刷部品 SUPrint・setView を使わない画面・2026-11-02）。
           prepare はページの中で動く関数で、sh.arg を受けて紙を組み、組めたら真を返す。ready は組んだ後の紙の目印
           （印刷の時だけ見える紙もあるので、見えるかではなく置かれたかで待つ） */
        const ok = await p.evaluate(sh.prepare, sh.arg === undefined ? null : sh.arg);
        if (!ok) throw new Error('印刷の準備ができない（' + sh.key + '）');
        await p.waitForSelector(sh.ready, { state: 'attached', timeout: 15000 });
        await p.waitForTimeout(500);
      } else {
      await p.evaluate((v) => window.setView(v), sh.view);
      await p.waitForSelector(sh.ready, { timeout: 15000 });
      await p.waitForTimeout(500);
      /* 印刷のダイアログは開かない（window.print を空にする）。準備（用紙・文字の大きさの採寸）は画面と同じ道を通る。
         後始末の保険タイマーは入居者マスタでは60秒なので、撮り終わるまで準備は外れない */
      const ready = await p.evaluate((k) => { window.print = function () {}; window.SUPrint.print(k); return document.body.classList.contains('su-printing'); }, sh.print);
      if (!ready) throw new Error('印刷の準備ができない（' + sh.print + '）');
      }
      await p.emulateMedia({ media: 'print' });
      await p.waitForTimeout(300);
      shots.push(await fullShot(p, 1));
      if (r === 0) {
        const pdf = path.join(outDir, `${key}.pdf`);
        await p.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
        m.printPages = pdfPages(pdf);
      }
    } catch (e) { if (r === 0) m.errors.push('帳票: ' + String(e.message || e).split('\n')[0].slice(0, 160)); }
    if (r === 0) m.errors.push(...o.errors);
    await context.close();
  }
  if (shots.length) {
    const w = writeShots(path.join(outDir, `${key}.print`), shots);
    if (w.note.length) m.wobble = `${REPEAT}回中 ` + w.note.join('・');
    if (w.tiles) m.tiles = { print: { count: w.tiles, cssHeight: TILE_CSS } };
  }
  sheetMetrics[key] = m;
  console.log(`${file} の帳票「${sh.key}」: 印刷 ${m.printPages == null ? '?' : m.printPages}ページ` + (m.errors.some((e) => e.startsWith('帳票: ')) ? ' / 撮れなかった' : ''));
}

writeJson(path.join(outDir, 'metrics.json'), { at: new Date().toISOString(), fixedTime: FIXED_TIME.toISOString(), hideReport, repeat: REPEAT, pages: metrics, sheets: sheetMetrics });
await browser.close();
await srv.close();
/* 撮影そのものの失敗（開けない・撮れない・PDF）は終了コード 1。画面の JS エラー（pageerror）は記録だけ（比較側で増減を見る） */
const shootFail = Object.entries(metrics).filter(([f]) => pages.includes(f)).filter(([, m]) => Object.values(m.errors).flat().some((e) => /^(開けない|撮影|PDF): /.test(e)));
if (shootFail.length) { console.log('撮影に失敗: ' + shootFail.map(([f]) => f).join('、')); process.exit(1); }
