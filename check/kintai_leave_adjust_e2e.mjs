/* check/kintai_leave_adjust_e2e.mjs — 有給の残りを途中で直す（代表者の指示 2026-12-24・統合 0257）を、勤怠管理（kintai.html）の有給の窓で通しで確かめる
 *
 *   node check/kintai_leave_adjust_e2e.mjs（run-all には入れない・夜だけの通し試験が回す）
 *
 * 確かめること: 1. 「残りを直す」で今の残りが欄に入り、開いただけでは保存していない直しにならない  2. 理由なし・変えていない・形の違う値は送らない
 *   3. 差（増減）・数えていた使用・読んだ記録の印を送り、残り・一覧・履歴用の理由が画面に出る  4. ほかの人の直しと重なったら、書いた値を残して今の残りを読み直す
 *   5. 直しの取り消し  6. ほかの保存をしても、書きかけの直しが残る  7. 直しの表が無いデータベースでは欄を出さない  8. iPhone 幅で押す所 44px 以上・横はみ出し0・例外0
 *   9. 送る直前に読み直し、開いてから使用・取り消しがあれば送らずに今の残りを見せる  10. 直した後に足した今日の有休が、直した後の残りから引かれる  11. 書きかけを黙って消さない
 *   12. 確かめの間に窓を閉じて開き直しても、捨てた直しを送らない・開いた別の人の書きかけを消さない
 *   13. 24か月より古いシフトの有休も数え、残りが増えて見えない
 * 通信は全部偽物・★架空データだけ。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), OUT = ensureDir(path.join(HERE, 'out', 'kintai_leave_adjust'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const NOW = new Date(FIXED_TIME), DAY = new Date(NOW.getTime() + 9 * 3600e3).toISOString().slice(0, 10), Y = +DAY.slice(0, 4);
const SID = 'sK03', GD = (Y - 1) + DAY.slice(4), GID = '00000000-0000-4000-8000-0000000a0001';
const st = { calls: [], adjusts: [], uses: [], hasTable: true, race: false, uid: 0, slow: 0 };
const sig = () => JSON.stringify([st.uses.map((u) => [u.id, !!u.voided_at]), st.adjusts.map((a) => [a.id, !!a.voided_at])]);
const use = (d, n) => st.uses.push({ id: '00000000-0000-4000-8000-0000000c' + String(1000 + st.uid++), staff_id: SID, use_date: d, days: n, note: '', voided_at: null });
const row = (p) => ({ id: '00000000-0000-4000-8000-0000000b' + String(1000 + st.adjusts.length), staff_id: p.p_staff_id, grant_kind: p.p_grant_kind, grant_id: p.p_grant_id, grant_date: p.p_grant_date, days: p.p_days, adj_date: DAY, base_uses: p.p_uses, reason: p.p_reason, created_at: DAY + 'T00:00:0' + st.adjusts.length + 'Z', voided_at: null });

const server = await startServer(ROOT), browser = await chromium.launch();
try {
  const open = async (vp) => {
    const ctx = await browser.newContext({ viewport: vp });
    await ctx.addInitScript((s) => { try { for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { /* 既定で動く */ } }, Object.assign({}, FX.storage, { kintai_tab: 'leave' }));
    for (const r of FX.routes) {
      if (r.match !== FX.URL + '/**') { await ctx.route(r.match, r.handle); continue; }
      await ctx.route(r.match, async (route) => {
        const req = route.request(), m = /\/rest\/v1\/rpc\/([a-z_0-9]+)/.exec(req.url()), name = m ? m[1] : '';
        let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
        const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }, body: JSON.stringify(v) });
        if (req.method() === 'OPTIONS') return r.handle(route);
        if (name) st.calls.push([name, p]);
        if (name === 'kintai_leave_get' && st.old) return json({ ok: true, profiles: [{ staff_id: SID, skip_grants: ['2025-12-01'], rev: 1 }], uses: [], adjusts: [], sigs: {},
          grants: [['2023-09-01', 10], ['2024-09-01', 11]].map(([d, n], i) => ({ id: '00000000-0000-4000-8000-0000000a010' + i, staff_id: SID, grant_date: d, days: n, kind: 'manual', note: '', voided_at: null })) });
        if (name === 'kintai_month_get' && st.old) {
          const mo = FX.monthOf(p.p_ym), n = { '2023-10': 10, '2025-02': 5 }[p.p_ym] || 0;
          mo.schedule = mo.schedule.filter((r) => r.staff_id !== SID).concat(Array.from({ length: n }, (_, i) => ({ staff_id: SID, work_date: p.p_ym + '-' + String(i + 3).padStart(2, '0'), seq: 1, office: 'day', start_at: null, end_at: null, break_min: 0, kind: 'paid', symbol: '有', paid_min: 480 })));
          mo.schedule.push({ staff_id: 'sK02', work_date: p.p_ym + '-20', seq: 9, office: 'day', start_at: p.p_ym + '-20T00:00:00Z', end_at: p.p_ym + '-20T09:00:00Z', break_min: 60, kind: 'work', symbol: '日', paid_min: 0 });   /* 記録の無い月分にしない */
          return json(mo);
        }
        if (name === 'kintai_leave_get') return json(Object.assign({ ok: true, profiles: [{ staff_id: SID, opening_date: GD, skip_grants: ['2025-12-01'], rev: 1 }], grants: [{ id: GID, staff_id: SID, grant_date: GD, days: 8.4, kind: 'opening', note: '', voided_at: null }], uses: st.uses }, st.hasTable ? { adjusts: st.adjusts, sigs: { [SID]: sig() } } : {}));
        if (name === 'kintai_leave_adjust_add') {
          if (st.race) { st.race = false; st.adjusts.push(row(Object.assign({}, p, { p_days: -1, p_reason: 'ほかの人の直し' }))); }
          if (p.p_seen !== sig()) return json({ ok: false, error: 'conflict' });
          st.adjusts.push(row(p)); return json({ ok: true, id: 'x' });
        }
        if (name === 'kintai_leave_adjust_void') { st.adjusts.forEach((a) => { if (a.id === p.p_id) { a.voided_at = 'now'; a.void_reason = p.p_reason; } }); return json({ ok: true }); }
        if (name === 'kintai_leave_use_add') { use(p.p_use_date, p.p_days); return json({ ok: true, id: 'u' }); }
        if (name === 'kintai_month_get' && st.slow) await new Promise((ok) => setTimeout(ok, st.slow));
        return r.handle(route);
      });
    }
    const page = await ctx.newPage(), errs = [], asks = [];
    await page.clock.setFixedTime(FIXED_TIME);
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('dialog', (d) => { asks.push(d.message()); d.accept(); });
    await page.goto(server.url + '/kintai.html');
    await page.waitForSelector('[data-act="lv-open"][data-sid="' + SID + '"]', { timeout: 30000 });
    await page.click('[data-act="lv-open"][data-sid="' + SID + '"]');
    await page.waitForSelector('#lv-reason');
    return { ctx, page, errs, asks };
  };
  const sent = (n) => st.calls.filter((c) => c[0] === n);
  const { ctx, page, errs, asks } = await open({ width: 1280, height: 900 });
  const body = () => page.textContent('#g-dlg-b'), msg = () => page.textContent('#e-msg'), toast = (re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById('g-toast').textContent), re, { timeout: 15000 });
  const redrawn = (re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById('g-dlg-b').textContent), re, { timeout: 8000 });

  t('8.4日の付与が丸められずに出る・初めは直す欄を隠す', /8\.4/.test(await body()) && !(await page.isVisible('#lv-j-days')));
  await page.click('[data-act="lv-adj-open"]');
  t('「残りを直す」で今の残り 8.4 が欄に入る', (await page.inputValue('#lv-j-days')) === '8.4' && (await page.inputValue('#lv-j-hours')) === '' && /今の残り/.test(await page.textContent('#lv-j-head')));
  await page.screenshot({ path: path.join(OUT, 'open.png') });
  await page.click('[data-act="lv-adj-add"]');
  t('変えていなければ送らない', /変わっていません/.test(await msg()) && !sent('kintai_leave_adjust_add').length);
  await page.fill('#lv-j-days', '10'); await page.click('[data-act="lv-adj-add"]');
  t('理由が無ければ送らない', /理由/.test(await msg()) && !sent('kintai_leave_adjust_add').length);
  await page.fill('#lv-j-reason', '見本の理由'); await page.fill('#lv-j-hours', '8'); await page.click('[data-act="lv-adj-add"]');
  t('1日の時間以上の時間は送らない', /より短く/.test(await msg()) && !sent('kintai_leave_adjust_add').length);
  await page.fill('#lv-j-hours', '4'); await page.click('[data-act="lv-adj-add"]'); await toast('保存しました'); await redrawn('残りを直した日');
  const c1 = sent('kintai_leave_adjust_add')[0][1];
  t('差（10日4時間 − 8.4日 ＝ 2.1日）と読んだ記録の印・数えていた使用・付与の番号・理由を送る', c1.p_days === 2.1 && c1.p_seen === '[[],[]]' && JSON.stringify(c1.p_uses) === '{}' && c1.p_grant_id === GID && c1.p_grant_kind === 'opening' && c1.p_grant_date === GD && c1.p_reason === '見本の理由', c1);
  t('残りが 10.5 日になり、一覧に理由が出る', /残り10\.5 日/.test(await body()) && /見本の理由/.test(await body()));
  await page.screenshot({ path: path.join(OUT, 'saved.png') });

  await page.click('[data-act="lv-adj-open"]'); await page.fill('#lv-j-days', '5'); await page.fill('#lv-j-hours', ''); await page.fill('#lv-j-reason', '重なり'); st.race = true;
  await page.click('[data-act="lv-adj-add"]'); await page.waitForFunction(() => /記録が変わったため/.test(document.getElementById('e-msg').textContent), null, { timeout: 8000 });
  t('ほかの人の直しと重なったら保存せず、今の残り 9.5 を見せて書いた値を残す', (await page.inputValue('#lv-j-days')) === '5' && (await page.inputValue('#lv-j-reason')) === '重なり' && /9\.5 日/.test(await page.textContent('#lv-j-head')) && st.adjusts.length === 2);
  await page.click('[data-act="lv-adj-add"]'); await redrawn('残り5 日');
  t('もう一度押すと、読み直した残りとの差 −4.5 で保存する', sent('kintai_leave_adjust_add').slice(-1)[0][1].p_days === -4.5);

  await page.click('[data-act="lv-adj-void"]');
  t('取り消しは理由が要る', /理由/.test(await msg()) && !sent('kintai_leave_adjust_void').length);
  await page.fill('#lv-reason', '入れ間違い'); await page.click('[data-act="lv-adj-void"]'); await redrawn('取り消し: 入れ間違い');
  t('新しい直しを取り消すと残りが 9.5 日に戻る', /残り9\.5 日/.test(await body()));

  await page.click('[data-act="lv-adj-open"]'); await page.fill('#lv-j-days', '7'); await page.fill('#lv-u-date', DAY); await page.click('[data-act="lv-use-add"]'); await redrawn('残り8\\.5 日');
  t('ほかの保存をしても、書きかけの直しが残る（今の残りは数え直す）', (await page.isVisible('#lv-j-days')) && (await page.inputValue('#lv-j-days')) === '7' && /8\.5 日/.test(await page.textContent('#lv-j-head')));
  const a0 = asks.length;
  await page.click('[data-act="lv-adj-close"]'); await page.click('[data-act="lv-adj-open"]');
  t('やめてから開き直すと今の残りが入る', (await page.inputValue('#lv-j-days')) === '8.5');
  const box = async () => [await page.inputValue('#lv-j-days'), await page.inputValue('#lv-j-hours'), await page.inputValue('#lv-j-reason')];
  await page.click('[data-act="lv-adj-close"]'); await page.click('#g-dlg [data-act="dlg-close"]'); await page.click('[data-act="lv-open"][data-sid="' + SID + '"]');
  t('「やめる」の後は、閉じる時に「保存していない直し」と聞かない', asks.length === a0, asks);
  await page.click('[data-act="lv-adj-open"]'); await page.fill('#lv-j-days', '3'); await page.click('[data-act="lv-adj-open"]');
  t('同じ付与の「残りを直す」をもう一度押しても、書いた値が残る', (await box())[0] === '3');
  await page.click('[data-act="lv-adj-close"]'); await page.click('[data-act="lv-adj-open"]'); await page.fill('#lv-j-reason', '理由だけ');
  const PREV = new Date(NOW.getTime() - 864e5 * 2 + 9 * 3600e3).toISOString().slice(0, 10);
  await page.fill('#lv-u-date', PREV); await page.click('[data-act="lv-use-add"]'); await redrawn('今の残り 7\\.5 日');
  t('残りを書いていない時は、ほかの保存の後に今の残り 7.5 を入れ直し、理由は残す', JSON.stringify(await box()) === JSON.stringify(['7.5', '', '理由だけ']), await box());
  const n0 = sent('kintai_leave_adjust_add').length;
  await page.fill('#lv-j-days', '10'); use(new Date(NOW.getTime() - 864e5 * 3 + 9 * 3600e3).toISOString().slice(0, 10), 1); await page.click('[data-act="lv-adj-add"]');
  await page.waitForFunction(() => /記録が変わったため/.test(document.getElementById('e-msg').textContent), null, { timeout: 20000 });
  t('開いてから別の端末で使用が足されていたら、送らずに今の残り 6.5 を見せ、書いた値を残す', sent('kintai_leave_adjust_add').length === n0 && /6\.5 日/.test(await page.textContent('#lv-j-head')) && JSON.stringify(await box()) === JSON.stringify(['10', '', '理由だけ']), await box());
  const live = st.adjusts.filter((a) => !a.voided_at)[0]; live.voided_at = 'now'; live.void_reason = '別の端末'; await page.click('[data-act="lv-adj-add"]');
  await page.waitForFunction((d) => !new RegExp(d).test(document.getElementById('lv-j-head').textContent) && /記録が変わったため/.test(document.getElementById('e-msg').textContent), '6\\.5 日', { timeout: 20000 });
  t('開いてから直しが取り消されていても、送らずに見せ直す', sent('kintai_leave_adjust_add').length === n0);
  await page.fill('#lv-j-days', '0'); await page.click('[data-act="lv-adj-add"]'); await redrawn('残り0 日');
  await page.click('[data-act="lv-adj-open"]'); await page.fill('#lv-j-days', '2'); await page.fill('#lv-j-reason', '残りが足りない'); await page.click('[data-act="lv-adj-add"]'); await redrawn('残り2 日');
  use(new Date(NOW.getTime() - 864e5 * 4 + 9 * 3600e3).toISOString().slice(0, 10), 1); await page.click('#g-dlg [data-act="dlg-close"]'); await page.click('[data-act="lv-reload"]'); await page.waitForFunction((s) => { const b = document.querySelector('[data-act="lv-open"][data-sid="' + s + '"]'); return b && /1 日/.test(b.closest('tr').cells[4].textContent); }, SID, { timeout: 20000 });
  await page.click('[data-act="lv-open"][data-sid="' + SID + '"]');
  t('0 日から 2 日へ直した後に、抜けていた有休を1日足すと残り 1 日になる（付与の無い使用にしない）', /残り1 日/.test(await body()) && !/付与の無い使用/.test(await body()));
  await page.click('[data-act="lv-adj-open"]'); await page.screenshot({ path: path.join(OUT, 'last.png') });
  /* 確かめの間に閉じる（月分の読み込みを遅らせて待ちを作る） */
  const SID2 = await page.evaluate((s) => [...document.querySelectorAll('[data-act="lv-open"]')].map((b) => b.getAttribute('data-sid')).find((x) => x !== s), SID);
  for (const who of [SID, SID2]) {
    if (!(await page.isVisible('#lv-j-box'))) { await page.click('#g-dlg [data-act="dlg-close"]'); await page.click('[data-act="lv-open"][data-sid="' + SID + '"]'); await page.click('[data-act="lv-adj-open"]'); }
    const n1 = sent('kintai_leave_adjust_add').length;
    await page.fill('#lv-j-days', '5'); await page.fill('#lv-j-reason', '捨てる直し'); st.slow = 300; await page.click('[data-act="lv-adj-add"]');
    await page.click('#g-dlg [data-act="dlg-close"]'); await page.click('[data-act="lv-open"][data-sid="' + who + '"]'); await page.fill('#lv-u-note', '書きかけ');
    await page.waitForFunction(() => /窓を閉じたため/.test((document.getElementById('g-toast') || {}).textContent || ''), null, { timeout: 20000 }); st.slow = 0;
    t('確かめの間に閉じて' + (who === SID ? '同じ人' : '別の人') + 'を開いたら、捨てた直しを送らず、書きかけのメモも残る', sent('kintai_leave_adjust_add').length === n1 && (await page.inputValue('#lv-u-note')) === '書きかけ');
    await page.evaluate(() => { document.getElementById('g-toast').textContent = ''; });
  }
  await page.click('#g-dlg [data-act="dlg-close"]'); await page.click('[data-act="lv-open"][data-sid="' + SID + '"]'); await page.click('[data-act="lv-adj-open"]');
  const sx = await page.evaluate(() => { const b = document.getElementById('g-dlg-b'); return b.scrollWidth - b.clientWidth; });
  t('PC: 窓の中身が横にはみ出さない', sx <= 0, sx);
  t('例外 0', !errs.length, errs);
  await ctx.close();

  const ph = await open({ width: 390, height: 844 });
  await ph.page.click('[data-act="lv-adj-open"]');
  await ph.page.click('#g-dlg [data-act="dlg-close"], #g-dlg [data-act="close"]', { timeout: 3000 }).catch(() => ph.page.keyboard.press('Escape'));
  t('欄を開いただけなら、閉じる時に「保存していない直し」と聞かない', ph.asks.length === 0, ph.asks);
  if (!(await ph.page.isVisible('#lv-reason'))) await ph.page.click('[data-act="lv-open"][data-sid="' + SID + '"]');
  await ph.page.click('[data-act="lv-adj-open"]');
  const sz = await ph.page.evaluate(() => ['lv-adj-open', 'lv-adj-add', 'lv-adj-close', 'lv-adj-void'].map((a) => { const e = document.querySelector('#g-dlg-b [data-act="' + a + '"]'); return e ? Math.round(e.getBoundingClientRect().height) : 0; }).concat(['lv-j-days', 'lv-j-hours', 'lv-j-reason'].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().height))));
  const over = await ph.page.evaluate(() => document.documentElement.scrollWidth - innerWidth + Math.max(0, document.getElementById('lv-j-box').scrollWidth - document.getElementById('lv-j-box').clientWidth));
  t('iPhone 幅: 押す所と入力は 44px 以上・横はみ出し 0', sz.every((h) => h >= 44) && over <= 0, { sz, over });
  await ph.page.locator('#lv-j-box').screenshot({ path: path.join(OUT, 'phone.png') });
  t('例外 0（iPhone 幅）', !ph.errs.length, ph.errs); await ph.ctx.close();

  st.hasTable = false;
  const old = await open({ width: 1280, height: 900 });
  t('直しの表が無いデータベースでは欄もボタンも出さず、窓は今までどおり開く', !(await old.page.$('[data-act="lv-adj-open"]')) && !(await old.page.$('#lv-j-box')) && !!(await old.page.$('[data-act="lv-grant-add"]')) && !old.errs.length, old.errs);
  await old.ctx.close();

  /* 24か月より古いシフトの有休（2026-12-24）: 付与 2023/9 10日・2024/9 11日、有休 2023年10月 10日・2025年2月 5日 → 2026/1/14 の残りは 6 日 */
  st.old = true; st.calls = [];
  const far = await open({ width: 1280, height: 900 }), txt = await far.page.textContent('#g-dlg-b'), yms = sent('kintai_month_get').map((c) => c[1].p_ym).sort();
  t('シフトの有休が24か月より古くても残りは 6 日・付与の無い使用にもしない・いちばん早い入職日の月（2019/4）まで読む', /残り6 日/.test(txt) && !/付与の無い使用/.test(txt) && yms[0] === '2019-04' && !far.errs.length, [yms[0], txt.slice(0, 200), far.errs]);
  await far.ctx.close();
} finally { await browser.close(); await server.close(); }
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
