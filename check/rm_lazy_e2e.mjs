/* check/rm_lazy_e2e.mjs — 入居者マスタの窓の部品を「その窓を開いた時だけ読む」（rm-lazy.js・2026-12-13 本人指示）を、本物の画面と架空データで通して確かめる。
 *
 *   node check/rm_lazy_e2e.mjs
 *
 * 確かめること（通信は全部横取りし、外へは出ない。共通 DB の受診の結果の薬・家族構成図の直しの候補の一覧は、この試験の偽物が架空の1件で答える）:
 *   1. 開いた直後（使えるようになった時と、入口のボタンが件数つきで出た時）には、窓の部品（hv-med-calc.js・hv-med-alert.js・rm-hvmed.js・
 *      geno-fam-calc.js・rm-genofam.js）を1本も読まない。入口のボタンは今までどおり件数つきで出る
 *   2. 「🏥 受診の結果の薬」を押すと3本を1回ずつ読み、窓が開いて一覧が出る。閉じてもう一度押しても読み直さない
 *   3. 「👪 家族構成図からの直しの候補」も同じ（2本を1回ずつ・窓が開いて一覧が出る）
 *   4. 窓の部品が読めなかった時は窓を開かず「…読み込めませんでした。通信を確かめて、もう一度押してください。」と出し、
 *      もう一度押すと読めなかった部品だけを読み直して窓が開く（読めた部品は読み直さない）
 *   5. 現場の端末では、窓の部品も一覧も読まず、入口のボタンを出さない
 *   6. どの場面でも画面のエラー（pageerror）が 0 件
 * ★架空データだけ（CLAUDE.md §2-1）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const LAZY = ['hv-med-calc.js', 'hv-med-alert.js', 'rm-hvmed.js', 'geno-fam-calc.js', 'rm-genofam.js'];
const HV_ROW = { visit_id: '11111111-2222-3333-4444-555555555555', resident_id: 'R01', resident_name: '見本 丁', visit_date: '2026-11-01', hospital_name: '見本医院',
  med_before: '見本錠5mg 1錠 朝食後', med_after: '見本錠10mg 1錠 朝食後', state: 'pending', rev: 1, handed_at: '2026-11-02T01:00:00Z', handed_by: 'clerk@example.test' };
const GF_ROW = { id: 'p1', resident_id: 'R02', resident_name: '見本 戊', state: 'pending', rev: 1, sent_at: '2026-11-02T01:00:00Z', sent_by: 'clerk@example.test',
  items: [{ before: { name: '見本 一郎', rel: '長男', tel: '' }, after: { name: '見本 一朗', rel: '長男', tel: '' } }] };
const SAMPLE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

async function open(opts) {
  const o = Object.assign({ role: 'office', failOnce: '' }, opts || {});
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const st = { reqs: [], rpc: [], failed: 0 };
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(fx.respond(body)) });
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  /* この試験の偽物（後に登録した方が先に効く） */
  await ctx.route(SB + '/rest/v1/rpc/{hv_med_list,geno_fam_list,hv_alert_review_get}', (route) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = route.request().url().split('/rpc/')[1].split('?')[0];
    st.rpc.push(name);
    const out = name === 'hv_med_list' ? { ok: true, rows: [HV_ROW], can_decide: true } : name === 'geno_fam_list' ? { ok: true, rows: [GF_ROW] } : { ok: true, latest: null, other: null };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(out) });
  });
  /* 窓の部品を1回だけ読めなくする（4 の場面） */
  if (o.failOnce) {
    await ctx.route('**/' + o.failOnce + '*', (route) => {
      if (!st.failed) { st.failed++; return route.abort(); }
      return route.continue();
    });
  }
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e_init')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e_init', '1'); } },
    Object.assign({}, fx.storage, { su_device_role: o.role }));
  /* SUPerf.ready を呼んだ時刻（使えるようになった時）を控える（check/load-latency.mjs と同じ包み方） */
  await ctx.addInitScript(() => {
    let held;
    Object.defineProperty(window, 'SUPerf', { configurable: true, get() { return held; }, set(v) {
      if (v && typeof v.ready === 'function') { const o = v.ready; v.ready = function () { if (window.__suReadyAt == null) window.__suReadyAt = Math.round(performance.now()); return o.apply(this, arguments); }; }
      held = v;
    } });
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 160)));
  p.on('request', (r) => { const f = new URL(r.url()).pathname.split('/').pop(); if (LAZY.includes(f)) st.reqs.push(f); });
  await p.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
  return { ctx, p, errs, st };
}
const count = (st, f) => st.reqs.filter((x) => x === f).length;
const modalOn = (p, id) => p.$eval('#' + id, (m) => m.classList.contains('on')).catch(() => false);

try {
  /* ── 1〜3 事務所PC・事務所のログイン ── */
  {
    const { ctx, p, errs, st } = await open({});
    await p.waitForFunction(() => window.__suReadyAt != null, null, { timeout: 20000 });
    t('1. 使えるようになった時には窓の部品を1本も読まない', st.reqs.length === 0, st.reqs);
    await p.waitForFunction(() => { const a = document.getElementById('hvmOpen'), b = document.getElementById('gfmOpen'); return a && !a.hidden && b && !b.hidden; }, null, { timeout: 20000 });
    const txt = await p.evaluate(() => [document.getElementById('hvmOpen').textContent, document.getElementById('gfmOpen').textContent]);
    /* 架空の候補は 2026-11-02 に渡したので3日以上（2026-12-14 本人指示で「うち3日以上」を足した。3日未満の文は check/unit/hv_med_page_test.js の B7） */
    t('1b. 入口のボタンは件数つきで出る（受診の結果の薬・家族構成図の直しの候補）', /受診の結果の薬（反映待ち 1・うち3日以上 1）/.test(txt[0]) && /家族構成図からの直しの候補（反映待ち 1）/.test(txt[1]), txt);
    t('1c. ボタンが出た時も窓の部品を読まない', st.reqs.length === 0, st.reqs);

    await p.click('#hvmOpen');
    await p.waitForFunction(() => { const m = document.getElementById('mHvMed'); return m && m.classList.contains('on') && /見本医院|見本 丁/.test(document.getElementById('hvmBody').textContent); }, null, { timeout: 15000 });
    t('2. 押すと受診の結果の薬の部品3本を1回ずつ読み、窓が開いて一覧が出る', count(st, 'hv-med-calc.js') === 1 && count(st, 'hv-med-alert.js') === 1 && count(st, 'rm-hvmed.js') === 1, st.reqs);
    t('2b. 家族構成図の直しの候補の部品はまだ読まない', count(st, 'geno-fam-calc.js') === 0 && count(st, 'rm-genofam.js') === 0, st.reqs);
    await p.click('#hvmClose');
    await p.waitForFunction(() => !document.getElementById('mHvMed').classList.contains('on'), null, { timeout: 5000 });
    await p.click('#hvmOpen');
    await p.waitForFunction(() => document.getElementById('mHvMed').classList.contains('on'), null, { timeout: 5000 });
    t('2c. 閉じてもう一度押しても読み直さない', count(st, 'rm-hvmed.js') === 1 && count(st, 'hv-med-calc.js') === 1, st.reqs);
    await p.click('#hvmClose');

    await p.click('#gfmOpen');
    await p.waitForFunction(() => { const m = document.getElementById('mGenoFam'); return m && m.classList.contains('on') && /見本 戊/.test(document.getElementById('gfmBody').textContent); }, null, { timeout: 15000 });
    t('3. 押すと家族構成図の直しの候補の部品2本を1回ずつ読み、窓が開いて一覧が出る', count(st, 'geno-fam-calc.js') === 1 && count(st, 'rm-genofam.js') === 1, st.reqs);
    await p.click('#gfmClose');
    await p.waitForFunction(() => !document.getElementById('mGenoFam').classList.contains('on'), null, { timeout: 5000 });
    const btn = await p.evaluate(() => document.getElementById('gfmOpen').textContent);
    t('3b. 閉じた後も入口のボタンは件数つきのまま', /反映待ち 1/.test(btn), btn);
    t('6. 画面のエラー 0 件（事務所PC）', errs.length === 0, errs);
    await ctx.close();
  }

  /* ── 4 読めなかった時 ── */
  {
    const { ctx, p, errs, st } = await open({ failOnce: 'rm-genofam.js' });
    await p.waitForFunction(() => { const b = document.getElementById('gfmOpen'); return b && !b.hidden; }, null, { timeout: 20000 });
    await p.click('#gfmOpen');
    await p.waitForFunction(() => /読み込めませんでした/.test((document.getElementById('toast') || {}).textContent || ''), null, { timeout: 15000 });
    const msg = await p.evaluate(() => document.getElementById('toast').textContent);
    t('4. 読めなかった時は窓を開かず、もう一度押すよう出す', !(await modalOn(p, 'mGenoFam')) && /家族構成図からの直しの候補の画面を読み込めませんでした。通信を確かめて、もう一度押してください。/.test(msg), msg);
    t('4b. 読めなかった部品のタグは残さない', await p.evaluate(() => !Array.prototype.some.call(document.scripts, (s) => /rm-genofam\.js/.test(s.getAttribute('src') || ''))));
    await p.click('#gfmOpen');
    await p.waitForFunction(() => document.getElementById('mGenoFam').classList.contains('on'), null, { timeout: 15000 });
    t('4c. もう一度押すと読めなかった部品だけを読み直して窓が開く（読めた部品は読み直さない）', count(st, 'rm-genofam.js') === 2 && count(st, 'geno-fam-calc.js') === 1, st.reqs);
    t('6b. 画面のエラー 0 件（読めなかった場面）', errs.length === 0, errs);
    await ctx.close();
  }

  /* ── 5 現場の端末 ── */
  {
    const { ctx, p, errs, st } = await open({ role: 'field' });
    await p.waitForTimeout(4000);
    const hid = await p.evaluate(() => [document.getElementById('hvmOpen'), document.getElementById('gfmOpen')].every((b) => !b || b.hidden));
    t('5. 現場の端末では窓の部品も一覧も読まず、入口のボタンを出さない', st.reqs.length === 0 && !st.rpc.includes('hv_med_list') && !st.rpc.includes('geno_fam_list') && hid, { reqs: st.reqs, rpc: st.rpc, hid });
    t('6c. 画面のエラー 0 件（現場の端末）', errs.length === 0, errs);
    await ctx.close();
  }
} catch (e) {
  fail++; console.log('  ✗ 試験が止まりました: ' + String(e && e.message).slice(0, 300));
} finally {
  await browser.close();
  srv.close();
}
console.log('\n入居者マスタの窓の部品を開いた時だけ読む: ' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
