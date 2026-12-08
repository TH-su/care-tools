#!/usr/bin/env node
/* check/facility_boot_e2e.mjs — 架空の2施設目で、全画面を最初から立ち上げる通しの試験（2026-12-08 新設・本人指示）
 *
 *   node check/facility_boot_e2e.mjs                 … 架空の2施設目（check/fixtures/facility-profile.alt3f.mjs）で (A)(B)(C) を通す
 *   node check/facility_boot_e2e.mjs --only A,C      … 段を絞る（直している間の確かめ用）
 *   node check/facility_boot_e2e.mjs --settle 1500  … 開いてから待つミリ秒（既定 1500）
 *
 * facility-swap.mjs（施設の差し替えの確かめ）は、ログインしていない・データの無い端末で開くだけなので、事務所向けの画面は覆い（SUAppGate）で
 * 止まり、階・営業曜日・事業所の分かれ道を通らない。この試験は、施設の導入手順の順（何も入っていない端末 → 接続設定・端末の用途・ログイン → 各画面）で
 * 架空の2施設目を立ち上げ、施設情報で変えた所（階・事業所・営業曜日）が画面に効いていることまで確かめる。
 *
 *   (A) 何も入っていない端末: 全画面（facility-swap.mjs の PAGES・EXTRA_PAGES＝表は二重に持たない）を開き、
 *       画面のエラー0件・見本の名前が0件・施設情報を読む画面は配った施設情報を読んだこと
 *   (B) 導入の後の端末（接続先・事務所PC・事務所のアカウントでログイン・入居者と週間計画は架空データ）: 同じ全画面を開き、
 *       画面のエラー0件・見本の名前が0件・見本と同じ既定の階の名前（１階・２階）が画面の文字に0件
 *   (C) 施設情報で変えた所が効いている:
 *       デイ利用表 … 階の区画が 東三階・東二階・東一階（３階の方は東三階）・一覧表の曜日の列が営業曜日（日曜あり・土曜なし）・
 *                    営業曜日でない土曜の予定は利用表タブだけに列を足して出す・昼食の場所の呼び名
 *       フェイスシート・入居者マスタ … 階の一覧に 東三階 の区画があり、３階の方が入る
 *       メニュー … 事業所の名前が配った施設のもの
 * 通信は全部横取りして偽物が答える（check/fixtures/flow.mjs の入居者マスタ GAS・統合同期 GAS・Supabase）。横取りしていない外への要求は止めて数える。
 * データはすべて架空。画面のコードは1文字も変えない。成功で exit 0、1つでも落ちたら exit 1、Chrome を起動できない等で確かめられない時は 2。
 * ・check/unit/run-all.mjs には入れない（全画面を2回開くので時間がかかる）。組み立ての軽い確かめは check/unit/facility_boot_test.js
 * ・訪問の無い施設は、今の施設情報の形の確かめ（facility-secret-check.mjs）が通さないので合否に使わない（直書きの一覧は PR 本文）
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import { PAGES, EXTRA_PAGES, profileNames, displayNames, loadProfile, SAMPLE_PROFILE_FILE } from './facility-swap.mjs';
import * as F from './fixtures/flow.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
export const BOOT_PROFILE_FILE = path.join(HERE, 'fixtures', 'facility-profile.alt3f.mjs');

/* ── 架空の入居者（3階建て。居室の先頭の数字が階） ──
   入居者マスタの記録は flow.mjs の12名を使い、居室だけ 101〜104・201〜204・301〜304 に置き直す */
export function bootRecords() {
  return F.masterRecords().map((r, i) => ({ ...r, room: String((1 + Math.floor(i / 4)) * 100 + 1 + (i % 4)) }));
}
/* 週間計画: 通所は 日曜（6）・月曜（0）・水曜（2）。1名だけ営業曜日でない土曜（5）にも通所の予定を持つ（黙って落とさないかを見る）。
   dayOfWeek は 0=月..6=日（週間計画と同じ） */
export const SAT_ONLY_IDX = 9;   // 居室 302 の方
export function bootCareDb(records) {
  const db = F.careDb(records);
  db.residents.forEach((r, i) => {
    const dc = (dow, tag) => ({ id: `fb${i}_${tag}`, dayOfWeek: dow, serviceType: 'daycare', category: '', startTime: '09:30', endTime: '16:00', detail: '機能訓練', notes: '', units: 0, bathing: dow === 6 });
    r.events = [dc(i % 2 ? 6 : 0, 'a'), dc(2, 'b')].concat(i === SAT_ONLY_IDX ? [dc(5, 'sat')] : []);
  });
  return db;
}

/* 使い捨てのプロファイルは playwright の newContext（何も残らない文脈）で足りる。端末1台＝文脈1つ */
async function makeEnv(browser, srv, { seeded }) {
  const st = { master: F.createMaster(bootRecords()), kv: F.createKv({ care_schedule_v2: bootCareDb(bootRecords()) }), sb: [], ext: [], errors: [], tag: '' };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP', serviceWorkers: 'block' });
  if (seeded) {
    /* 導入の後の端末＝接続設定（入居者マスタ・統合同期）・端末の用途（事務所PC）・事務所のアカウントでログイン済み。最初の1回だけ入れる */
    await context.addInitScript((s) => {
      try {
        if (localStorage.getItem('__boot_seeded') === '1') return;
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
        localStorage.setItem('__boot_seeded', '1');
      } catch (e) { /* 端末の控えが使えない時は何もしない */ }
    }, F.storage('office'));
  }
  const gasBody = (req) => { if (req.method() === 'GET') return Object.fromEntries(new URL(req.url()).searchParams); try { return JSON.parse(req.postData() || '{}'); } catch (e) { return {}; } };
  const gas = (respond) => (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(gasBody(route.request()))) });
  const sb = F.supabase(st, 'office');
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url + '/')) {
      if (/^[^?]*\/su-backend\.json(\?|$)/.test(u.slice(srv.url.length))) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(F.FLAGS_OFF) });
      return route.continue();
    }
    if (/^(data|blob|about):/.test(u)) return route.continue();
    if (seeded && u.startsWith(F.MASTER_URL)) return gas(st.master.respond)(route);
    if (seeded && u.startsWith(F.SYNC_URL)) return gas(st.kv.respond)(route);
    if (u.startsWith(F.SB + '/')) {
      /* 何も入っていない端末はログインしていない＝ログインの確かめに「ログインしていません」で答える（覆いで止まるのが正しい） */
      if (!seeded) return route.fulfill({ status: 401, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: '{"message":"check: not signed in"}' });
      return sb(route);
    }
    /* 移転の案内（kotowaza-jiten.html）が移転先へ移る画面の読み込みは、案内の役目そのもの＝外への通信に数えない（止めるだけ） */
    if (st.tag === 'kotowaza-jiten.html' && route.request().resourceType() === 'document') return route.abort('blockedbyclient');
    st.ext.push(route.request().method() + ' ' + u.slice(0, 120));
    return route.abort('blockedbyclient');
  });
  context.on('page', (page) => {
    page.on('pageerror', (e) => st.errors.push((st.tag ? st.tag + ': ' : '') + String(e && e.message).slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/.test(m.text())) st.errors.push((st.tag ? st.tag + ': ' : '') + 'CSP で止まった: ' + m.text().slice(0, 100)); });
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
  });
  return { context, st };
}

/* 画面の文字（見出し・本文の textContent・入力欄の値）と、読んだ施設情報の施設名 */
async function seen(page) {
  return page.evaluate(() => {
    const vals = [];
    for (const el of document.querySelectorAll('input, textarea, select')) { try { vals.push(el.value || ''); } catch (e) { /* 読めない欄 */ } }
    let read = null;
    try { const g = window.SUFacility && window.SUFacility.get && window.SUFacility.get(); read = g ? String(g.facilityName || '') : null; } catch (e) { read = null; }
    return { all: [document.title, document.body ? document.body.textContent : '', vals.join('\n')].join('\n'), visible: document.body ? document.body.innerText : '', read };
  });
}
async function waitFor(fn, timeout = 15000, step = 200) {
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - t0 > timeout) return v;
    await new Promise((r) => setTimeout(r, step));
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const settle = Number(args.settle || 1500);
  const ONLY = args.only && args.only !== 'true' ? String(args.only).split(',').map((x) => x.trim().toUpperCase()) : null;
  const want = (s) => !ONLY || ONLY.includes(s);
  let pass = 0, fail = 0;
  const t = (name, ok, info) => {
    if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 400))); }
  };

  const profile = await loadProfile(BOOT_PROFILE_FILE);
  const sample = await loadProfile(SAMPLE_PROFILE_FILE);
  const sampleNames = profileNames(sample);
  const wantFacility = profile.facilityName;
  const ALL = [...PAGES, ...EXTRA_PAGES];
  const floorLabels = profile.floors.map((f) => f.label);
  const recs = bootRecords();
  const third = recs.filter((r) => r.room.startsWith('3'));
  const satOnly = recs[SAT_ONLY_IDX];

  let browser, srv;
  try {
    const pw = loadPlaywright();
    srv = await startServer(ROOT, 0, { facilityProfile: profile });
    browser = await pw.chromium.launch();
  } catch (e) {
    console.log('確かめられません（Chrome を起動できない・配信を立てられない）: ' + String(e.message || e).split('\n')[0]);
    try { if (srv) await srv.close(); } catch (er) { /* 止まっている */ }
    process.exit(2);
  }
  console.log(`施設の立ち上げの通し試験: 配った施設情報 ${path.relative(ROOT, BOOT_PROFILE_FILE)}（${wantFacility}・${profile.floors.length}階建て・通所の営業曜日 ${(profile.offices.find((o) => o.kind === '通所') || {}).days.join('')}）／${ALL.length} 画面`);

  /* 全画面を順に開く（A と B で共通） */
  async function sweep(env, label, { checkDefaultFloors }) {
    for (const pg of ALL) {
      env.st.tag = pg.file;
      const n0 = env.st.errors.length;
      const page = await env.context.newPage();
      let s = null, openErr = null;
      try {
        await page.goto(srv.url + '/' + pg.file, { waitUntil: 'load', timeout: 30000 });
        await page.waitForFunction(() => { const Fa = window.SUFacility; return !Fa || typeof Fa.ready !== 'function' || Fa.ready(); }, null, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(settle);
        s = await seen(page);
      } catch (e) { openErr = String(e.message || e).split('\n')[0].slice(0, 160); }
      await page.close().catch(() => {});
      const errs = env.st.errors.slice(n0);
      const found = s ? sampleNames.filter((x) => s.all.includes(x)) : [];
      const bad = [];
      if (openErr) bad.push('開けない: ' + openErr);
      if (errs.length) bad.push('画面のエラー ' + errs.length + '件: ' + errs.slice(0, 2).join(' / '));
      if (found.length) bad.push('見本の名前: ' + found.join('、'));
      if (s && pg.reads && s.read !== wantFacility) bad.push('読んだ施設名が違う（' + (s.read == null ? '読めていない' : '別の施設') + '）');
      /* 見本と同じ既定の階の名前（１階・２階）。配った施設は 東一階 などなので、画面に出たら施設情報を通らずに書いた階の名前 */
      if (s && checkDefaultFloors) { const df = ['１階', '２階'].filter((x) => s.visible.includes(x)); if (df.length) bad.push('既定の階の名前が見える: ' + df.join('、')); }
      t(`${label} ${pg.title}（${pg.file}）`, bad.length === 0, bad);
    }
    t(`${label} 横取りしていない外への通信なし`, env.st.ext.length === 0, [...new Set(env.st.ext)].slice(0, 5));
  }

  try {
    if (want('A')) {
      console.log('\n— (A) 何も入っていない端末で全画面を開く —');
      const env = await makeEnv(browser, srv, { seeded: false });
      try { await sweep(env, '(A)', { checkDefaultFloors: false }); } finally { await env.context.close(); }
    }
    if (want('B')) {
      console.log('\n— (B) 導入の後の端末（接続先・事務所PC・ログイン済み・架空データ）で全画面を開く —');
      const env = await makeEnv(browser, srv, { seeded: true });
      try { await sweep(env, '(B)', { checkDefaultFloors: true }); } finally { await env.context.close(); }
    }
    if (want('C')) {
      console.log('\n— (C) 施設情報で変えた所（階・事業所・営業曜日）が画面に効いている —');
      const env = await makeEnv(browser, srv, { seeded: true });
      try {
        /* デイ利用表 */
        env.st.tag = 'daycare-roster.html';
        let page = await env.context.newPage();
        await page.goto(srv.url + '/daycare-roster.html', { waitUntil: 'load' });
        const roster = await waitFor(() => page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('#roster tbody tr'));
          if (!rows.length) return null;
          let floor = ''; const byName = {}; const floors = [];
          for (const tr of rows) {
            const f = tr.querySelector('th.col-flr');
            if (f) { floor = f.textContent.trim(); floors.push(floor); }
            for (const td of tr.querySelectorAll('td.user')) { const nm = td.textContent.trim(); if (nm) byName[nm] = floor; }
          }
          const days = Array.from(document.querySelectorAll('#roster thead th.th-day')).map((th) => th.textContent.trim());
          return Object.keys(byName).length ? { floors, byName, days } : null;
        }));
        t('デイ利用表: 名簿が出る', !!roster, roster);
        if (roster) {
          const fl = [...new Set(roster.floors)];
          t('デイ利用表: 階の区画は 東三階・東二階・東一階 の順（上の階から）', JSON.stringify(fl.filter((x) => floorLabels.includes(x))) === JSON.stringify(['東三階', '東二階', '東一階']), fl);
          t('デイ利用表: 既定の階の名前（１階・２階）の区画が無い', !fl.some((x) => /^[１２]階$/.test(x)), fl);
          t('デイ利用表: ３階の方（' + third.length + '名）は 東三階 の区画にいる', third.every((r) => roster.byName[r.name] === '東三階'), third.map((r) => [r.name, roster.byName[r.name]]));
          t('デイ利用表（利用表タブ）: 曜日の列に日曜があり、営業曜日でない土曜は予定のある方がいるので列を足して出す（黙って落とさない）', roster.days.includes('日') && roster.days.includes('土'), roster.days);
        }
        /* 一覧表（デイ利用者一覧表）: 営業曜日だけ（日曜あり・土曜なし） */
        await page.click('button[role="tab"][data-sc="sc-daylist"]');
        const daylist = await waitFor(() => page.evaluate(() => {
          const sc = document.getElementById('sc-daylist');
          if (!sc) return null;
          const txt = sc.innerText || '';
          const heads = Array.from(sc.querySelectorAll('thead th')).map((th) => th.textContent.trim()).filter((x) => /^[月火水木金土日]$/.test(x));
          return heads.length ? { heads, txt: txt.slice(0, 4000) } : null;
        }));
        t('デイ利用者一覧表: 曜日の列は営業曜日（月火水木金日・土曜なし）', daylist && JSON.stringify(daylist.heads.slice(0, 6)) === JSON.stringify(['月', '火', '水', '木', '金', '日']) && !daylist.heads.includes('土'), daylist && daylist.heads);
        t('デイ利用者一覧表: 昼食の場所の呼び名（daycareNotes の lunchPlace＝東食堂）が出る', daylist && daylist.txt.includes(profile.daycareNotes.lunchPlace), daylist && daylist.txt.slice(0, 200));
        await page.close();

        /* 週間計画の利用者一覧（横断一覧）: 通所の曜日の列が営業曜日（日曜あり・土曜なし）・日曜の予定に○（2026-12-08） */
        env.st.tag = 'care-schedule.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/care-schedule.html', { waitUntil: 'load' });
        await page.waitForFunction(() => { const Fa = window.SUFacility; return !Fa || typeof Fa.ready !== 'function' || Fa.ready(); }, null, { timeout: 8000 }).catch(() => {});
        const sunUser = bootCareDb(recs).residents.find((r) => r.events.some((e) => e.dayOfWeek === 6));
        await waitFor(() => page.evaluate(() => document.querySelectorAll('#rl-tbody tr').length > 0 || !!document.querySelector('[data-on-click="openResidentListModal"]')));
        await page.click('[data-on-click="openResidentListModal"]');
        const rl = await waitFor(() => page.evaluate((nm) => {
          const heads = Array.from(document.querySelectorAll('#rl-table thead th.rl-day')).map((th) => th.textContent.trim());
          const row = Array.from(document.querySelectorAll('#rl-tbody tr')).find((tr) => { const c = tr.querySelector('td.rl-name'); return c && c.textContent.startsWith(nm); });
          if (!row) return null;
          const cells = Array.from(row.querySelectorAll('td.rl-day')).map((td) => td.textContent.trim());
          const all = Array.from(row.children).length, headAll = document.querySelectorAll('#rl-table thead th').length;
          return { heads, cells, all, headAll };
        }, sunUser.name));
        t('週間計画（利用者一覧）: 通所の曜日の列は営業曜日（月火水木金日・土曜なし）', !!rl && rl.heads.join('') === '月火水木金日', rl && rl.heads);
        t('週間計画（利用者一覧）: 日曜に通う方の日曜の列に○', !!rl && rl.cells[rl.heads.indexOf('日')] === '○', rl);
        t('週間計画（利用者一覧）: 行の桁と見出しの桁がそろう', !!rl && rl.all === rl.headAll, rl && [rl.all, rl.headAll]);
        await page.close();

        /* フェイスシート（一覧）: 階の区画に 東三階 */
        env.st.tag = 'facesheet.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/facesheet.html', { waitUntil: 'load' });
        await page.click('button.vtab[data-v="fl2"]');
        const fsTxt = await waitFor(() => page.evaluate((nm) => { const s = document.body.innerText || ''; return s.includes(nm) && s.includes('入居者') ? s : null; }, third[0].name));
        t('フェイスシート（階別）: 東一階・東二階・東三階 の区画がある', !!fsTxt && floorLabels.every((l) => fsTxt.includes(l + '入居者')), fsTxt && fsTxt.slice(0, 300));
        t('フェイスシート（階別）: ３階の方は 東三階 の区画に入る（階未設定に落ちない）', await page.evaluate((nm) => { for (const h of document.querySelectorAll('h2, h3, .sec-h, .secH, div')) { if (h.children.length === 0 && /階未設定/.test(h.textContent)) { const sec = h.parentElement; return !(sec && sec.textContent.includes(nm)); } } return true; }, third[0].name));
        t('フェイスシート（階別）: 既定の階の名前（１階・２階）が出ない', !!fsTxt && !/[１２]階/.test(fsTxt), fsTxt && (fsTxt.match(/.{0,10}[１２]階.{0,10}/) || [''])[0]);
        await page.close();

        /* 入居者マスタ: 階の一覧に 東三階 */
        env.st.tag = 'resident-master.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
        await page.waitForSelector(`.rcard[data-id="${third[0].id}"]`, { timeout: 15000 }).catch(() => {});
        t('入居者マスタ: ３階の方が名簿に出る', (await page.evaluate(() => document.body.innerText || '')).includes(third[0].name));
        /* 食形態の「配布用」（mf）はボタンが無く、食形態の画面の中から移る＝画面の切り替えの関数（setView）で開く */
        const rmView = async (v, ok) => { if (await page.$(`button.vtab[data-v="${v}"]`)) await page.click(`button.vtab[data-v="${v}"]`); else await page.evaluate((x) => window.setView(x), v); return waitFor(() => page.evaluate((src) => { const s = document.body.innerText || ''; return new Function('s', 'return ' + src)(s) ? s : null; }, ok)); };
        const rmFl = await rmView('fl2', "s.includes('東三階入居者')");
        t('入居者マスタ（階別）: 東一階・東二階・東三階 の区画がある', !!rmFl && floorLabels.every((l) => rmFl.includes(l + '入居者')), rmFl && rmFl.slice(0, 300));
        t('入居者マスタ（階別）: 既定の階の名前（１階・２階）が出ない', !!rmFl && !/[１２]階/.test(rmFl));
        const rmMf = await rmView('mf', "s.includes('［東三階］')");
        t('入居者マスタ（食形態一覧）: 階の見出しに［東三階］［東二階］［東一階］', !!rmMf && floorLabels.every((l) => rmMf.includes('［' + l + '］')), rmMf && rmMf.slice(0, 300));
        const rmRoom = await rmView('room', "s.includes('（東三階）')");
        t('入居者マスタ（居室一覧）: 間取り（roomPlan）の3階分（東三階）の図が出る', !!rmRoom && profile.floors.every((f) => rmRoom.includes('居室の割り当て（' + f.label + '）')), rmRoom && rmRoom.slice(0, 300));
        await page.close();

        /* メニュー: 事業所の名前 */
        env.st.tag = 'index.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
        const ixTxt = await waitFor(() => page.evaluate(() => { const s = document.body.innerText || ''; return s.length > 200 ? s : null; }));
        const names = displayNames(profile);
        t('メニュー: 配った施設の事業所の名前が出る', !!ixTxt && names.some((n) => ixTxt.includes(n)), names.filter((n) => ixTxt && ixTxt.includes(n)));
        await page.close();

        t('(C) 画面のエラー（pageerror）なし', env.st.errors.length === 0, env.st.errors);
        t('(C) 横取りしていない外への通信なし', env.st.ext.length === 0, [...new Set(env.st.ext)].slice(0, 5));
        void satOnly;
      } finally { await env.context.close(); }
    }
  } finally {
    try { await browser.close(); } catch (e) { /* 閉じている */ }
    try { await srv.close(); } catch (e) { /* 止まっている */ }
  }
  console.log(`\nまとめ: 合格 ${pass}／不合格 ${fail}`);
  process.exit(fail ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
