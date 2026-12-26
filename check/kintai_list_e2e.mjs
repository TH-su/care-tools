/* check/kintai_list_e2e.mjs — 勤怠管理の「勤怠一覧」「シフト表」のタブ（kintai-list.js・2026-11-28 本人指示）の通し試験と撮影
 *   node check/kintai_list_e2e.mjs
 * 偽のデータベース（check/fixtures/kintai.mjs）で本物の Chromium を開き、
 *   1. タブが「月の一覧」の後に2つ足される・前に開いていたタブで戻る
 *   2. 勤怠一覧: 1人1行・列（労働日数〜遅刻早退）・数字は月の一覧と同じ（総勤務）・探す欄で絞れる・氏名で個人の月へ
 *   3. シフト表: 期間の日の列・予定の時刻／所定休日・出勤者数の行・事務所の絞り込み
 *   4. 幅390 で横はみ出し 0（表は枠の中で横に送る）・画面のエラー 0
 * を確かめ、check/out/kintai_list/ に絵を残す。★架空データだけ。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_list'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const YM = '2025-12';

async function open(browser, base, tabName, opt, extra) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }, opt || {}));
  await ctx.addInitScript((s) => { try { if (sessionStorage.getItem('__e2e_init')) return; sessionStorage.setItem('__e2e_init', '1'); for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { /* 既定 */ } }, Object.assign({}, FX.storage, { kintai_tab: tabName, kintai_ym: YM }));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  if (extra) await ctx.route(extra.match, extra.handle);   /* 後に足した方が先に当たる */
  const page = await ctx.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(base + '/kintai.html');
  return { ctx, page, errs };
}

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1. 勤怠一覧 —');
  {
    const { ctx, page, errs } = await open(browser, server.url, 'list');
    await page.waitForSelector('#g-main table.kl-t tbody tr', { timeout: 20000 });
    const order = await page.$$eval('.tabs button', (bs) => bs.map((b) => b.getAttribute('data-tab')).join());
    t('タブ「勤怠一覧」「シフト表」が「月の一覧」の後に足される', order.indexOf('grid,list,shift') >= 0, order);
    t('前に開いていた「勤怠一覧」で開く', (await page.getAttribute('.tabs button[data-tab="list"]', 'aria-selected')) === 'true');
    const heads = await page.$$eval('#g-main table.kl-t thead th', (ths) => ths.map((x) => x.textContent.trim()));
    t('列: 氏名・従業員番号・入社日・部門・雇用形態・労働日数・総勤務・法定内・時間外・法定休日・深夜・欠勤日数・遅刻早退', heads.join() === '氏名,従業員番号,入社日,部門,雇用形態,労働日数,総勤務,法定内,時間外,法定休日,深夜,欠勤日数,遅刻早退', heads);
    const n = await page.locator('#g-main table.kl-t tbody tr').count();
    t('1人1行', n >= 2, n);
    const cnt = await page.textContent('#g-main .pl-cnt');
    t('件数「1 - n / n」', cnt.trim() === '1 - ' + n + ' / ' + n, cnt);
    await page.screenshot({ path: path.join(OUT, 'list_pc.png'), fullPage: true });
    /* 総勤務は月の一覧と同じ */
    const first = await page.$eval('#g-main table.kl-t tbody tr', (tr) => ({ nm: tr.querySelector('.kl-nm').textContent, work: tr.children[6].textContent.trim() }));
    await page.click('[data-tab="grid"]');
    await page.waitForSelector('#g-main table.grid tbody tr');
    const gw = await page.$$eval('#g-main table.grid tbody tr', (trs, nm) => { const tr = trs.find((x) => x.querySelector('.nm button') && x.querySelector('.nm button').textContent === nm); return tr ? tr.querySelector('.sr2').textContent.trim() : null; }, first.nm);
    t('総勤務は「月の一覧」の総労働と同じ', gw === first.work, { list: first.work, grid: gw });
    await page.click('[data-tab="list"]');
    await page.waitForSelector('#kl-q');
    await page.fill('#kl-q', first.nm.slice(-2));
    await page.waitForTimeout(500);   /* 探す欄は打ち終わりを少し待ってから描き直す（250ms） */
    const m = await page.locator('#g-main table.kl-t tbody tr').count();
    t('探す欄で絞れて、打っている間も欄から外れない', m >= 1 && m < n && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'kl-q', { m, n });
    await page.fill('#kl-q', '');
    await page.click('#g-main table.kl-t tbody tr .kl-nm');
    await page.waitForTimeout(200);
    t('氏名を押すと個人の月を開く', (await page.getAttribute('.tabs button[data-tab="person"]', 'aria-selected')) === 'true');
    /* 途中にカーソルを置いて1字足しても、カーソルの位置が戻る（反証レビュー 2026-11-28） */
    await page.click('[data-tab="list"]'); await page.waitForSelector('#kl-q');
    await page.fill('#kl-q', 'ab'); await page.waitForTimeout(500);
    await page.focus('#kl-q'); await page.evaluate(() => document.getElementById('kl-q').setSelectionRange(1, 1)); await page.keyboard.type('x'); await page.waitForTimeout(500);
    const caret = await page.evaluate(() => { const q = document.getElementById('kl-q'); return { v: q.value, s: q.selectionStart, f: document.activeElement === q }; });
    t('探す欄: 途中に打った字が途中に入り、描き直した後もカーソルは打った所', caret.v === 'axb' && caret.s === 2 && caret.f, caret);
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  console.log('\n— 2. シフト表 —');
  {
    /* 架空の2区分の日（見本 二美の最初の平日を 7:00-9:00 と 17:00-21:00 に分ける・本人指示 2026-12-16） */
    const split = { match: (u) => /\/rest\/v1\/rpc\/kintai_month_get/.test(String(u)), handle: async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fallback();
      let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
      const m = FX.monthOf(p.p_ym);
      const i = (m.schedule || []).findIndex((x) => x.staff_id === 'sK02' && x.kind === 'work');
      if (i >= 0) {
        const a = m.schedule[i], at = (hm) => a.start_at.replace(/T\d{2}:\d{2}/, 'T' + hm);
        m.schedule.splice(i, 1, Object.assign({}, a, { start_at: at('07:00'), end_at: at('09:00'), break_min: 0 }), Object.assign({}, a, { seq: 2, start_at: at('17:00'), end_at: at('21:00'), break_min: 0 }));
      }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(m) });
    } };
    const { ctx, page, errs } = await open(browser, server.url, 'shift', null, split);
    await page.waitForSelector('#g-main table.kl-shift tbody tr', { timeout: 20000 });
    const heads = await page.$$eval('#g-main table.kl-shift thead tr:first-child th', (ths) => ths.map((x) => x.textContent.trim()));
    t('先頭の列: 氏名・出勤時間・出勤日数・休日日数・有休残数・有休取得数・部門・雇用形態', heads.slice(0, 8).join() === '氏名,出勤時間,出勤日数,休日日数,有休残数,有休取得数,部門,雇用形態', heads.slice(0, 8));
    const days = heads.length - 8;
    t('日の列が期間の日数だけある（28〜31）', days >= 28 && days <= 31, days);
    t('出勤者数の行がある', (await page.locator('#g-main table.kl-shift .kl-cnt').count()) === 1);
    const cells = await page.$$eval('#g-main table.kl-shift tbody td.kl-s', (tds) => tds.map((x) => x.textContent));
    t('升は予定の時刻（HH:MM-HH:MM）か「所定休日」か「有休」', cells.length > 0 && cells.every((x) => /^(\d{1,2}:\d{2}-\d{1,2}:\d{2})(・\d{1,2}:\d{2}-\d{1,2}:\d{2})*$|^所定休日$|^有休$/.test(x)), cells.slice(0, 5));
    t('予定の時刻の升がある', cells.some((x) => /:/.test(x)));
    /* 予定が2つの日は上下2段・行の高さは変えない・升の幅は1区分の幅に収まる（本人指示 2026-12-16） */
    /* 有給の記録を裏で読み終えると表を描き直す。$$eval は「部品を集める」と「測る」が別の往復なので、間に描き直すと外れた部品を測って大きさが 0 になる。1回の往復で集めて測る（2026-12-26） */
    const two = await page.evaluate(() => {
      const tds = document.querySelectorAll('#g-main table.kl-shift tbody td.kl-s');
      const r = [];
      for (const td of tds) {
        const ps = td.querySelectorAll('.kl-p'); if (ps.length < 2) continue;
        const a = ps[0].getBoundingClientRect(), b = ps[1].getBoundingClientRect(), tr = td.closest('tr');
        const one = Array.from(tr.querySelectorAll('td.kl-s')).filter((x) => !x.querySelector('.kl-p'));
        const rowH = Math.max.apply(null, Array.from(tr.querySelectorAll('th,td')).map((x) => x.scrollHeight));
        r.push({ below: b.top >= a.bottom - 1, sameLeft: Math.abs(a.left - b.left) < 1, fit: td.scrollWidth <= td.clientWidth + 1, oneLine: Math.max(a.width, b.width) < td.clientWidth, btnH: td.querySelector('button').scrollHeight, rowH: tr.getBoundingClientRect().height, maxCell: rowH, dotHidden: getComputedStyle(td.querySelector('.kl-dot')).display === 'none', txt: td.textContent });
      }
      return r;
    });
    t('予定が2つの日の升は2段（2つ目が1つ目の下・左がそろう・「・」は画面に出さない）', two.length > 0 && two.every((x) => x.below && x.sameLeft && x.dotHidden), two.slice(0, 3));
    t('2段の升は押す所の高さ 36px のまま（行の高さを押し上げない）', two.length > 0 && two.every((x) => x.btnH <= 36), two.slice(0, 3));
    const rowHs = await page.evaluate(() => Array.from(document.querySelectorAll('#g-main table.kl-shift tbody tr')).map((tr) => Math.round(tr.getBoundingClientRect().height)));
    t('2段の升のある行も、ほかの行と同じ高さ', rowHs.length > 1 && rowHs.every((h) => h === rowHs[0]), rowHs);
    t('2段の升の文字は升の中に収まる（はみ出さない）・文字には「・」が残る（CSV と同じ）', two.length > 0 && two.every((x) => x.fit && x.oneLine && /・/.test(x.txt)), two.slice(0, 3));
    await page.screenshot({ path: path.join(OUT, 'shift_pc.png'), fullPage: false });
    /* 升を押すと出勤予定を直す窓がその人・その日で開く（2026-11-28） */
    const b0 = page.locator('#g-main table.kl-shift tbody td.kl-s button[data-act="sched-cell"]').nth(2);
    const want = { sid: await b0.getAttribute('data-sid'), date: await b0.getAttribute('data-date') };
    t('升はボタン（読み上げの名前に「予定を直す」）', /の予定を直す$/.test(await b0.getAttribute('aria-label') || ''), await b0.getAttribute('aria-label'));
    await b0.click();
    await page.waitForSelector('dialog[open]', { timeout: 10000 });
    const dlg = await page.evaluate(() => { const d = document.querySelector('dialog[open]'); const sel = d.querySelector('select'); const dt = d.querySelector('input[type="date"], select[id*="date"], input[id*="date"]'); return { title: d.textContent.slice(0, 60), sid: sel ? sel.value : null, date: dt ? dt.value : null }; });
    t('窓の題は「出勤予定を直す・入れる」・押した人と日が選ばれている', /出勤予定を直す・入れる/.test(dlg.title) && dlg.sid === want.sid && (dlg.date === want.date || dlg.date === null), [dlg, want]);
    await page.keyboard.press('Escape');
    /* 表の大きさ（縮める・広げる・ピンチ・本人指示 2026-12-16）。画面だけで、紙は変えない */
    const zs = () => page.evaluate(() => { const sw = document.querySelector('.kl-sw'), tb = sw.querySelector('table'), nm = tb.querySelector('tbody th.kl-sticky'), lb = document.getElementById('kl-zl');
      return { lbl: lb ? lb.textContent : null, z: getComputedStyle(tb).zoom, w: Math.round(tb.getBoundingClientRect().width), nmL: Math.round(nm.getBoundingClientRect().left - sw.getBoundingClientRect().left), sl: sw.scrollLeft, ta: getComputedStyle(sw).touchAction }; });
    const z0 = await zs();
    t('表の大きさのボタン（縮める・広げる・月全体・元の大きさ）と 100% の表示がある・表の中は指2本を画面の拡大に渡さない', z0.lbl === '100%' && (await page.locator('[data-act="kl-zo"],[data-act="kl-zi"],[data-act="kl-zf"],[data-act="kl-z1"]').count()) === 4 && /pan-x/.test(z0.ta), z0);
    await page.click('[data-act="kl-zo"]'); await page.click('[data-act="kl-zo"]');
    const z1 = await zs();
    t('「−」を2回で 64%・表の幅が縮む', z1.lbl === '64%' && z1.w < z0.w * 0.7, [z0, z1]);
    await page.evaluate(() => { document.querySelector('.kl-sw').scrollLeft = 300; });
    const z1s = await zs();
    t('縮めても、横に送った時に氏名の列が左に残る', z1s.sl > 0 && Math.abs(z1s.nmL) <= 1, z1s);
    /* 縮める下限は、月全体が枠の幅に収まる所（40% より小さくてよい・10% より小さくしない・本人指示 2026-12-16「まだあまり小さくならない」） */
    for (let i = 0; i < 20; i++) await page.click('[data-act="kl-zo"]');
    const zMinPc = await page.evaluate(() => { const sw = document.querySelector('.kl-sw'), tb = sw.querySelector('table'); return { lbl: document.getElementById('kl-zl').textContent, w: tb.getBoundingClientRect().width, cw: sw.clientWidth }; });
    t('「−」を続けると、月全体が枠の幅に収まる所まで縮む（40% より小さく・10% 以上）', parseInt(zMinPc.lbl, 10) < 40 && parseInt(zMinPc.lbl, 10) >= 10 && zMinPc.w <= zMinPc.cw + 1 && zMinPc.w >= zMinPc.cw * 0.95, zMinPc);
    await page.click('[data-act="kl-z1"]');
    await page.click('[data-act="kl-zf"]');
    t('「月全体」で一度に同じ大きさ（月全体が枠に収まる）になる', (await zs()).lbl === zMinPc.lbl, [await zs(), zMinPc]);
    await page.click('[data-act="kl-z1"]');
    t('「元の大きさ」で 100% に戻る', (await zs()).lbl === '100%');
    /* トラックパッドのピンチ（Chrome は ctrl＋ホイールで届く）を表の中で縮める側に */
    const sb = await page.locator('.kl-sw').boundingBox();
    await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, 40); await page.keyboard.up('Control');
    await page.waitForTimeout(150);
    const z2 = await zs();
    t('表の中のピンチ（ctrl＋ホイール）で縮まる', parseInt(z2.lbl, 10) < 100 && parseInt(z2.lbl, 10) >= 40, z2);
    /* ゆっくりのピンチ（小さな動きを何度も）でも縮まる（丸めで捨てない・反証レビュー） */
    const zb = parseInt(z2.lbl, 10);
    await page.keyboard.down('Control'); for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 0.4); await page.waitForTimeout(20); } await page.keyboard.up('Control');
    await page.waitForTimeout(150);
    const zSlow = parseInt((await zs()).lbl, 10);
    t('ゆっくりのピンチ（小さな動き40回）でも縮まる', zSlow < zb, [zb, zSlow]);
    /* 右端まで送ってから縮めても、真ん中に見えていた所が真ん中のまま（右端・下端で飛ばない・反証レビュー） */
    await page.click('[data-act="kl-z1"]');
    const edge = await page.evaluate(() => { const sw = document.querySelector('.kl-sw'); sw.scrollLeft = sw.scrollWidth; return { sl: sw.scrollLeft, cw: sw.clientWidth, sw: sw.scrollWidth }; });
    await page.click('[data-act="kl-zo"]');
    const edge2 = await page.evaluate(() => { const sw = document.querySelector('.kl-sw'); return { sl: sw.scrollLeft, max: sw.scrollWidth - sw.clientWidth }; });
    const wantSl = Math.min(edge2.max, (edge.sl + edge.cw / 2) * 0.8 - edge.cw / 2);
    t('右端で縮めても、見ていた所から飛ばない', edge.sl > 0 && Math.abs(edge2.sl - wantSl) <= 2, { edge, edge2, wantSl });
    await page.click('[data-act="kl-z1"]');
    await page.keyboard.down('Control'); await page.mouse.wheel(0, 40); await page.keyboard.up('Control'); await page.waitForTimeout(150);
    z2.lbl = (await zs()).lbl;
    /* 月を描き直しても大きさは変わらない（メモリだけ・端末に残さない） */
    await page.fill('#kl-q', 'zz'); await page.waitForTimeout(500); await page.fill('#kl-q', ''); await page.waitForTimeout(500);
    const z3 = await zs();
    t('描き直しても表の大きさはそのまま・端末に残さない', z3.lbl === z2.lbl && !(await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage, sessionStorage)).includes('kl-z'))), [z2, z3]);
    await page.emulateMedia({ media: 'print' });
    t('紙では表の大きさを変えない（zoom 1）', (await zs()).z === '1');
    await page.emulateMedia({ media: 'screen' });
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  console.log('\n— 2b. シフト表の指2本（iPhone）—');
  {
    const { ctx, page, errs } = await open(browser, server.url, 'shift', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.waitForSelector('#g-main table.kl-shift tbody tr', { timeout: 20000 });
    await page.waitForFunction(() => /読み込みました/.test(document.getElementById('g-sync').textContent), null, { timeout: 20000 });   /* 表は先に出て、取り込みの後にもう一度描き直す（2026-12-26） */
    const pinch = (from, to, want) => page.evaluate(([a, b]) => {
      const sw = document.querySelector('.kl-sw'), r = sw.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + Math.min(r.height / 2, 150), tg = sw.querySelector('tbody td');
      const mk = (d) => [new Touch({ identifier: 1, target: tg, clientX: cx - d / 2, clientY: cy }), new Touch({ identifier: 2, target: tg, clientX: cx + d / 2, clientY: cy })];
      const fire = (type, ts, cancel) => { const ev = new TouchEvent(type, { touches: ts, targetTouches: ts, changedTouches: ts, bubbles: true, cancelable: true }); tg.dispatchEvent(ev); return ev.defaultPrevented; };
      fire('touchstart', mk(a));
      const prevented = fire('touchmove', mk((a + b) / 2)) && fire('touchmove', mk(b));
      tg.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: mk(b), bubbles: true }));
      return prevented;
    }, [from, to]).then(async (prevented) => {   /* 描き直しは次の描画の時（requestAnimationFrame）なので、表示が変わるのを待つ */
      await page.waitForFunction((w) => document.getElementById('kl-zl').textContent === w, want, { timeout: 3000 }).catch(() => {});
      return { prevented, lbl: await page.textContent('#kl-zl') };
    });
    /* 読み込みの直後（描き直しの最中）に指を置いても効く */
    const p1 = await pinch(200, 100, '50%');
    t('指2本を狭めると表が縮む（画面ごとの拡大は止める）', p1.prevented && p1.lbl === '50%', p1);
    await page.screenshot({ path: path.join(OUT, 'shift_iphone_pinch50.png') });   /* 見るための絵。表は取り込みの後に作り直されるので、表の部品ではなく画面を撮る（撮る間に部品が入れ替わると止まる・2026-12-26） */
    const p2 = await pinch(60, 300, '200%');
    /* 1本目が表・2本目が表の外（見出しの上）でも、表の大きさに替える（反証レビュー） */
    const p3 = await page.evaluate(() => {
      const sw = document.querySelector('.kl-sw'), r = sw.getBoundingClientRect(), tg = sw.querySelector('tbody td'), out = document.querySelector('.kl-hd') || document.body;
      const mk = (d) => [new Touch({ identifier: 1, target: tg, clientX: r.left + 100, clientY: r.top + 40 }), new Touch({ identifier: 2, target: out, clientX: r.left + 100 + d, clientY: r.top - 20 })];
      const fire = (type, ts, el) => { const ev = new TouchEvent(type, { touches: ts, targetTouches: ts, changedTouches: ts, bubbles: true, cancelable: true }); el.dispatchEvent(ev); return ev.defaultPrevented; };
      fire('touchstart', mk(200), out);
      const pv = fire('touchmove', mk(100), out);
      fire('touchend', [], out);
      return pv;
    });
    const w3 = Math.round(200 * Math.hypot(100, 60) / Math.hypot(200, 60)) + '%';   /* 2本の指の間の長さの比（200% から） */
    await page.waitForFunction((w) => document.getElementById('kl-zl').textContent === w, w3, { timeout: 3000 }).catch(() => {});
    t('1本目が表・2本目が表の外でも縮む', p3 && (await page.textContent('#kl-zl')) === w3, [p3, await page.textContent('#kl-zl'), w3]);
    t('指2本を広げると表が広がる（200% まで）', p2.lbl === '200%', p2);
    /* 指2本を何度も狭めると、月全体が画面の枠に収まる所まで縮む（40% で止まらない・本人指示 2026-12-16） */
    for (let i = 0; i < 6; i++) await pinch(300, 60, null);
    await page.waitForTimeout(100);
    const pmin = await page.evaluate(() => { const sw = document.querySelector('.kl-sw'), tb = sw.querySelector('table'); return { lbl: document.getElementById('kl-zl').textContent, w: Math.round(tb.getBoundingClientRect().width), cw: sw.clientWidth }; });
    t('iPhone: 指2本で月全体が枠の幅に収まるまで縮む（40% より小さく・5% 以上）', parseInt(pmin.lbl, 10) < 40 && parseInt(pmin.lbl, 10) >= 5 && pmin.w <= pmin.cw + 1, pmin);
    await page.screenshot({ path: path.join(OUT, 'shift_iphone_fit.png') });   /* 表の部品ではなく画面を撮る（上の pinch50 と同じ理由） */
    await page.click('[data-act="kl-z1"]');
    await page.click('[data-act="kl-zf"]');
    const pf = await page.evaluate(() => { const sw = document.querySelector('.kl-sw'), tb = sw.querySelector('table'); return { lbl: document.getElementById('kl-zl').textContent, w: Math.round(tb.getBoundingClientRect().width), cw: sw.clientWidth, sl: sw.scrollLeft }; });
    t('iPhone:「月全体」で月の全部の日が枠の幅に収まる', pf.lbl === pmin.lbl && pf.w <= pf.cw + 1 && pf.sl === 0, [pf, pmin]);
    /* 「月全体」は何度押しても同じ大きさ・どの幅の iPhone でも収まる・横にすると その幅いっぱいまで戻る（2026-12-23） */
    const fitNow = async () => { await page.click('[data-act="kl-zf"]'); return page.evaluate(() => { const sw = document.querySelector('.kl-sw'), tb = sw.querySelector('table'), c = tb.rows[0].cells; return { lbl: document.getElementById('kl-zl').textContent, w: Math.round(tb.getBoundingClientRect().width), cw: sw.clientWidth, sw: sw.scrollWidth, days: c.length - 8, last: Math.round(c[c.length - 1].getBoundingClientRect().right - sw.getBoundingClientRect().left) }; }); };
    const zs2 = () => page.evaluate(() => ({ lbl: document.getElementById('kl-zl').textContent }));
    const again = []; for (let i = 0; i < 4; i++) again.push((await fitNow()).lbl);
    t('iPhone:「月全体」を続けて押しても、それより縮まない', again.every((x) => x === pf.lbl), [pf.lbl, again]);
    const fits = [];
    for (const [w, h] of [[430, 932], [375, 667], [360, 740], [320, 568], [844, 390], [1100, 800], [1280, 800], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(60);
      const f = await fitNow(), l = [f.lbl]; for (let i = 0; i < 3; i++) l.push((await fitNow()).lbl);
      await page.click('[data-act="kl-zo"]'); l.push((await zs2()).lbl); fits.push(Object.assign({ vw: w, l }, f));
    }
    t('「月全体」はどの幅でも（iPhone 430・375・360・320・横向き844・PC 1100・1280・1440）1回目から月の最後の日まで枠に収まる', fits.every((f) => f.days >= 28 && f.w <= f.cw + 1 && f.sw <= f.cw + 1 && f.last <= f.cw + 1), fits);
    t('どの幅でも「月全体」を続けて押す・その後「−」を押しても、大きさが行き来しない', fits.every((f) => f.l.every((x) => x === f.lbl)), fits.map((f) => [f.vw, f.l]));
    t('横にして「月全体」を押すと、横の幅に合わせて大きく戻る', parseInt(fits[4].lbl, 10) >= 15, fits[4]);
    await page.setViewportSize({ width: 390, height: 844 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    t('広げても画面の横はみ出し 0（表は枠の中で送る）', over <= 0, over);
    await page.screenshot({ path: path.join(OUT, 'shift_iphone_pinch150.png') });   /* 表の部品ではなく画面を撮る（上の pinch50 と同じ理由） */
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  console.log('\n— 3. iPhone の幅 —');
  for (const tb of ['list', 'shift']) {
    const { ctx, page, errs } = await open(browser, server.url, tb, { viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    await page.waitForSelector('#g-main table.kl-t tbody tr', { timeout: 20000 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    t(tb + ': 幅390 で横はみ出し 0（表は枠の中で横に送る）', over <= 0, over);
    await page.screenshot({ path: path.join(OUT, tb + '_iphone_dark.png'), fullPage: true });
    t(tb + ': 画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格（撮った絵: check/out/kintai_list/）');
process.exit(fail ? 1 : 0);
