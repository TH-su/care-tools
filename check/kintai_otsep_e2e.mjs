/* check/kintai_otsep_e2e.mjs — 勤怠管理の「この日の残業は、裁量手当（固定残業の手当）とは別に支給する」の✔︎を、本物の画面（kintai.html）で通しで確かめる
 * （2026-12-21 新設・代表者の決定 2026-12-21・care-backend 統合 0240）
 *
 * 実行: node check/kintai_otsep_e2e.mjs（check/ で npm install 済みか NODE_PATH に playwright。run-all には入れない）
 * 通信は全部偽物（check/fixtures/kintai.mjs の架空の職員・予定に、残業の打刻を足す）。本物の Supabase へは出ない。
 * 確かめること:
 *   1. 決める窓: ✔︎は初め使えない（認めるを選んでいない）・「認める」を選ぶと使える・✔︎を入れて決めると ot_sep: true を送る
 *   2. 読み直した後の直す窓: ✔︎が残っている（日の行の ot_sep）・残業を全部認めているので使える
 *   3. 直す窓で残業を「認めない」にして保存すると ot_sep: false を送り、読み直すと✔︎が外れている
 *   4. 直す窓で「まだ決めない」にすると✔︎は使えなくなる
 *   5. 直しの履歴の文（印を付けた・外した）
 *   6. 早出を認める・残業を認めないの日（反証レビュー 2026-12-21）: 決める窓でも直す窓でも✔︎は使え、印は残る。決める窓で残業だけ認めないを選んでも、早出を認めてある日の前からの印は消さない
 *   7. 早出も残業も認めない日は、決める窓でも直す窓でも印を外して送る
 * ★架空データだけ（CLAUDE.md §2-1）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_otsep'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const YM = '2025-12', D = '2025-12-02';
const iso = (d, hm) => d + 'T' + hm + ':00+09:00';
let pid = 0;
const P = (sid, kind, d, hm) => ({ id: '00000000-0000-4000-8000-' + String(910000000000 + (++pid)), staff_id: sid, kind, at: iso(d, hm), source: 'tablet', created_at: iso(d, hm), voided_at: null });
/* 予定は 9:00〜18:00（見本の月分）。12/2 一郎だけ 19:30 退勤（残業）・ほかはちょうど */
function punchesOf(base) {
  const out = [];
  base.schedule.filter((r) => r.kind === 'work').forEach((r) => {
    const d = r.work_date;
    if (r.staff_id === 'sK01' && d === D) { out.push(P('sK01', 'in', d, '09:00'), P('sK01', 'out', d, '19:30')); return; }
    if (r.staff_id === 'sK01' && EX.indexOf(d) >= 0) { out.push(P('sK01', 'in', d, '08:00'), P('sK01', 'out', d, '19:30')); return; }   /* 6・7: 早出と残業の両方 */
    out.push(P(r.staff_id, 'in', d, '09:00'), P(r.staff_id, 'out', d, '18:00'));
  });
  return out;
}
const D3 = '2025-12-03', D4 = '2025-12-04', D5 = '2025-12-05', EX = [D3, D4, D5];
const dayOf0 = (d, o) => Object.assign({ staff_id: 'sK01', work_date: d, rev: 1, early_ok: false, overtime_ok: false, break_min: null, note: null, day_mark: null, early_from: null, ot_until: null, early_ng: null, ot_ng: null, hol_out: false, ot_sep: false }, o);
/* 12/4 は前から印あり（早出も残業もまだ決めていない）・12/5 は早出を全部認めてあり印あり（残業だけ要確認） */
const days = { ['sK01|' + D4]: dayOf0(D4, { ot_sep: true }), ['sK01|' + D5]: dayOf0(D5, { early_ok: true, ot_sep: true }) }, sent = [], edits = [];
let PUN = null;
function month(ym) {
  const m = FX.monthOf(ym);
  if (!m.ok || ym !== YM) return m;
  if (!PUN) PUN = punchesOf(m);
  m.punches = PUN;
  m.days = Object.keys(days).map((k) => days[k]);
  m.month = null;
  return m;
}

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((st) => { try { for (const k in st) localStorage.setItem(k, st[k]); } catch (e) { /* 控えが使えない時は既定 */ } }, Object.assign({}, FX.storage, { kintai_tab: 'close', kintai_ym: YM }));
  await ctx.addInitScript((ym) => {
    let kv;
    Object.defineProperty(window, 'SUKv', { configurable: true, get() { return kv; }, set(v) {
      kv = v;
      if (v && typeof v === 'object') v.callShift = () => Promise.resolve({ ok: true, entries: { ['sched:' + ym + ':plan']: { data: { cells: {}, meta: { confirmedAt: ym + '-01T00:00:00+09:00' } } }, staff: { data: [] }, symbols: { data: [] }, settings: { data: {} } } });
    } });
  }, YM);
  for (const r of FX.routes) {
    if (r.match === FX.URL + '/**') {
      await ctx.route(r.match, (route) => {
        const req = route.request(), u = req.url();
        const m = /\/rest\/v1\/rpc\/([a-z_0-9]+)/.exec(u), name = m ? m[1] : '';
        let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
        const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
        if (req.method() !== 'OPTIONS' && name === 'kintai_month_get') return json(month(p.p_ym));
        if (req.method() !== 'OPTIONS' && name === 'kintai_month_rev') return json('rev-' + sent.length);
        if (req.method() !== 'OPTIONS' && name === 'kintai_edits_get') return json({ ok: true, edits: edits.slice() });
        if (req.method() !== 'OPTIONS' && name === 'kintai_day_put') {
          sent.push(p);
          const k = p.p_staff_id + '|' + p.p_date, cur = days[k] || { staff_id: p.p_staff_id, work_date: p.p_date, rev: 0, early_ok: false, overtime_ok: false, break_min: null, note: null, day_mark: null, early_from: null, ot_until: null, early_ng: null, ot_ng: null, hol_out: false, ot_sep: false };
          if ((cur.rev || 0) !== p.p_rev) return json({ ok: false, error: 'conflict' });
          /* 本物（0240）と同じ: 真偽か null だけ・null は外す */
          if ('ot_sep' in p.p_patch && p.p_patch.ot_sep !== null && typeof p.p_patch.ot_sep !== 'boolean') return json({ ok: false, error: 'badvalue' });
          const nx = Object.assign({}, cur, p.p_patch, { rev: (cur.rev || 0) + 1 });
          if (nx.ot_sep == null) nx.ot_sep = false;
          edits.push({ at: '2026-01-14T10:00:00+09:00', by: 'office@example.com', staff_id: p.p_staff_id, work_date: p.p_date, action: 'day_put', reason: p.p_reason, before: days[k] || null, after: nx });
          days[k] = nx;
          return json({ ok: true, rev: nx.rev });
        }
        return r.handle(route);
      });
    } else await ctx.route(r.match, r.handle);
  }
  const page = await ctx.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(server.url + '/kintai.html');
  await page.waitForSelector('[data-act="rvd-start"]', { timeout: 20000 });

  /* 1. 決める窓 */
  await page.click('[data-act="rvd-start"]');
  await page.waitForFunction(() => /12\/02/.test(document.getElementById('g-dlg-h').textContent), null, { timeout: 15000 });
  const lbl = await page.textContent('#g-dlg-b');
  t('決める窓: ✔︎の文と注記が出る', /この日の残業は、裁量手当（固定残業の手当）とは別に支給する/.test(lbl) && /別の業務を頼んだ時・人員不足の時だけ✔︎を入れます。固定残業の手当の無い人は、入れても変わりません。/.test(lbl));
  t('決める窓: 「認める」を選ぶ前は✔︎を使えない', await page.isDisabled('#e-otsep') && !(await page.isChecked('#e-otsep')));
  await page.check('input[name="d-om"][value="ok"]');
  t('決める窓: 「認める」を選ぶと✔︎を使える', !(await page.isDisabled('#e-otsep')));
  await page.check('input[name="d-om"][value="ng"]');
  t('決める窓: 「認めない」に替えると✔︎は使えない', await page.isDisabled('#e-otsep'));
  await page.check('input[name="d-om"][value="ok"]');
  await page.check('#e-otsep');
  await page.screenshot({ path: path.join(OUT, 'decide_otsep_pc.png') });
  await page.click('[data-act="rvd-save"]');
  await page.waitForFunction((n) => !document.getElementById('g-dlg').open || !/12\/02/.test(document.getElementById('g-dlg-h').textContent), null, { timeout: 15000 });
  const s1 = sent[0];
  t('決める窓: 残業を認める＋✔︎で overtime_ok と ot_sep: true を送る', s1 && s1.p_date === D && s1.p_patch.overtime_ok === true && s1.p_patch.ot_sep === true, s1);
  if (await page.evaluate(() => document.getElementById('g-dlg').open)) await page.click('[data-act="dlg-close"]').catch(() => null);
  await page.waitForFunction(() => !document.getElementById('g-dlg').open, null, { timeout: 15000 }).catch(() => null);

  /* 2. 読み直した後の直す窓 */
  const openEdit = async () => {
    await page.evaluate((d) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-act', 'edit'); b.setAttribute('data-sid', 'sK01'); b.setAttribute('data-date', d); b.id = 't-edit'; document.body.appendChild(b); b.click(); b.remove(); }, D);
    await page.waitForSelector('#g-dlg[open] #e-otsep', { timeout: 15000 });
  };
  await openEdit();
  t('直す窓: 読み直した後も✔︎が残っていて、残業を全部認めているので使える', await page.isChecked('#e-otsep') && !(await page.isDisabled('#e-otsep')) && await page.isChecked('input[name="e-om"][value="all"]'));
  await page.screenshot({ path: path.join(OUT, 'edit_otsep_pc.png') });
  await page.waitForFunction(() => /裁量手当とは別に支給する日にした/.test((document.getElementById('e-hist') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => null);
  t('直す窓の履歴: 「残業を裁量手当とは別に支給する日にした」', /残業を裁量手当とは別に支給する日にした/.test(await page.textContent('#e-hist')), await page.textContent('#e-hist'));
  /* 4. まだ決めないにすると使えない */
  await page.check('input[name="e-om"][value="none"]');
  t('直す窓: 「まだ決めない」にすると✔︎は使えない', await page.isDisabled('#e-otsep'));
  /* 3. 認めないにして保存すると外れる */
  await page.check('input[name="e-om"][value="ng"]');
  await page.fill('#e-reason', '私用で残った');
  await page.click('[data-act="dlg-save"]');
  await page.waitForFunction(() => !document.getElementById('g-dlg').open, null, { timeout: 15000 });
  const s2 = sent[sent.length - 1];
  t('直す窓: 残業を「認めない」にすると ot_sep: false を送る（✔︎は入ったままでも）', s2 && s2.p_patch.ot_sep === false && s2.p_patch.ot_ng === '私用で残った' && s2.p_patch.overtime_ok === false, s2);
  await page.waitForTimeout(500);
  await openEdit();
  t('直す窓: 読み直すと✔︎が外れていて、使えない', !(await page.isChecked('#e-otsep')) && await page.isDisabled('#e-otsep'));
  t('直す窓の履歴: 「裁量手当とは別に支給する印を外した」', /裁量手当とは別に支給する印を外した/.test(await page.textContent('#e-hist')), await page.textContent('#e-hist'));
  /* 印を変えない保存では ot_sep を送らない */
  await page.fill('#e-note', 'メモだけ');
  await page.fill('#e-reason', 'メモ');
  await page.click('[data-act="dlg-save"]');
  await page.waitForFunction(() => !document.getElementById('g-dlg').open, null, { timeout: 15000 });
  const s3 = sent[sent.length - 1];
  t('直す窓: 印を変えない保存では ot_sep を送らない', s3 && !('ot_sep' in s3.p_patch) && s3.p_patch.note === 'メモだけ', s3);
  /* 6・7（反証レビュー 2026-12-21）。12/2 は決め終えたので、決める窓は 12/3 から順に開く */
  const closeDlg = async () => {
    if (await page.evaluate(() => document.getElementById('g-dlg').open)) await page.click('[data-act="dlg-close"]').catch(() => null);
    await page.waitForFunction(() => !document.getElementById('g-dlg').open, null, { timeout: 15000 }).catch(() => null);
  };
  /* 決めて保存すると、画面は読み直した後に次の1件の窓を自分で開く。その窓が目当ての日ならそのまま使う
     （開くのを待たずに閉じようとすると、後から開いた窓が「1件目から決める」を覆って押せないことがあった・2026-12-21） */
  let decided = false;
  const openDecideAt = async (d) => {
    const md0 = d.slice(5).replace('-', '/');
    if (decided) {
      const got = await page.waitForFunction((x) => document.getElementById('g-dlg').open && document.getElementById('g-dlg-h').textContent.indexOf(x) >= 0, md0, { timeout: 15000 }).then(() => true, () => false);
      if (got) return;
    }
    decided = true;
    await closeDlg();
    await page.waitForSelector('[data-act="rvd-start"]', { timeout: 15000 });
    await page.click('[data-act="rvd-start"]');
    const md = d.slice(5).replace('-', '/');
    await page.waitForFunction((x) => document.getElementById('g-dlg').open && document.getElementById('g-dlg-h').textContent.indexOf(x) >= 0, md, { timeout: 15000 });
  };
  const lastSent = () => sent[sent.length - 1];
  const waitSent = async (n) => { for (let i = 0; i < 60 && sent.length <= n; i++) await page.waitForTimeout(100); };
  /* 6a. 決める窓（12/3）: 早出を認める・残業を認めない → ✔︎は使え、入れて決めると ot_sep: true */
  await openDecideAt(D3);
  await page.check('input[name="d-em"][value="ok"]');
  await page.check('input[name="d-om"][value="ng"]');
  t('6a 決める窓: 早出を認める・残業を認めないでも✔︎を使える', !(await page.isDisabled('#e-otsep')));
  await page.check('#e-otsep');
  await page.fill('#e-reason', '残業は指示なし');
  let n0 = sent.length;
  await page.click('[data-act="rvd-save"]');
  await waitSent(n0);
  const a6 = lastSent();
  t('6a 決める窓: 早出を認める・残業を認めない＋✔︎で early_ok と ot_sep: true を送る', a6 && a6.p_date === D3 && a6.p_patch.early_ok === true && a6.p_patch.ot_ng === '残業は指示なし' && a6.p_patch.ot_sep === true, a6);
  /* 7a. 決める窓（12/4・前から印あり）: 早出も残業も認めない → ot_sep: false */
  await openDecideAt(D4);
  await page.check('input[name="d-em"][value="ng"]');
  await page.check('input[name="d-om"][value="ng"]');
  t('7a 決める窓: 早出も残業も認めないと✔︎は使えない', await page.isDisabled('#e-otsep'));
  await page.fill('#e-reason', '指示なし');
  n0 = sent.length;
  await page.click('[data-act="rvd-save"]');
  await waitSent(n0);
  const a7 = lastSent();
  t('7a 決める窓: 早出も残業も認めないと ot_sep: false を送る', a7 && a7.p_date === D4 && a7.p_patch.ot_sep === false, a7);
  /* 6b. 決める窓（12/5・早出を全部認めてあり印あり）: 残業だけ「認めない」でも✔︎は使え、印を送らない（消さない） */
  await openDecideAt(D5);
  t('6b 決める窓: 早出を認めてある日は初めから✔︎を使え、印が入っている', !(await page.isDisabled('#e-otsep')) && await page.isChecked('#e-otsep'));
  await page.check('input[name="d-om"][value="ng"]');
  t('6b 決める窓: 残業だけ認めないにしても✔︎は使える', !(await page.isDisabled('#e-otsep')));
  await page.fill('#e-reason', '指示なし');
  n0 = sent.length;
  await page.click('[data-act="rvd-save"]');
  await waitSent(n0);
  const b6 = lastSent();
  t('6b 決める窓: 残業だけ認めないの保存で ot_sep を送らない（前からの印のまま）', b6 && b6.p_date === D5 && !('ot_sep' in b6.p_patch) && b6.p_patch.ot_ng === '指示なし', b6);
  await closeDlg();
  await page.waitForTimeout(500);
  /* 6c. 直す窓（12/3・早出を全部認める・残業を認めない・印あり）: ✔︎は使え、メモだけの保存で印は残る */
  const openEditAt = async (d) => {
    await closeDlg();
    await page.evaluate((x) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-act', 'edit'); b.setAttribute('data-sid', 'sK01'); b.setAttribute('data-date', x); document.body.appendChild(b); b.click(); b.remove(); }, d);
    await page.waitForSelector('#g-dlg[open] #e-otsep', { timeout: 15000 });
  };
  await openEditAt(D3);
  t('6c 直す窓: 早出を全部認める・残業を認めないの日も✔︎が入っていて使える', await page.isChecked('#e-otsep') && !(await page.isDisabled('#e-otsep')) && await page.isChecked('input[name="e-em"][value="all"]') && await page.isChecked('input[name="e-om"][value="ng"]'));
  await page.fill('#e-note', '早出は指示あり');
  await page.fill('#e-reason', 'メモ');
  n0 = sent.length;
  await page.click('[data-act="dlg-save"]');
  await waitSent(n0);
  const c6 = lastSent();
  t('6c 直す窓: 早出あり・残業なしの日の保存で印を外さない（ot_sep を送らない）', c6 && c6.p_date === D3 && !('ot_sep' in c6.p_patch) && c6.p_patch.note === '早出は指示あり', c6);
  await page.waitForTimeout(500);
  /* 7b. 直す窓（12/3）: 早出も「認めない」にすると✔︎は使えず、保存で ot_sep: false */
  await openEditAt(D3);
  t('6c 直す窓: 読み直した後も印が残っている', await page.isChecked('#e-otsep'));
  await page.check('input[name="e-em"][value="ng"]');
  t('7b 直す窓: 早出も残業も認めないと✔︎は使えない', await page.isDisabled('#e-otsep'));
  await page.fill('#e-reason', '早出も指示なし');
  n0 = sent.length;
  await page.click('[data-act="dlg-save"]');
  await waitSent(n0);
  const b7 = lastSent();
  t('7b 直す窓: 早出も残業も認めないで保存すると ot_sep: false を送る', b7 && b7.p_date === D3 && b7.p_patch.ot_sep === false && b7.p_patch.early_ok === false, b7);
  t('画面の例外 0', errs.length === 0, errs);
} finally {
  await browser.close();
  server.close && server.close();
}
console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
