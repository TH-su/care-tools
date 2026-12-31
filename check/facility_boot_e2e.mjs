#!/usr/bin/env node
/* check/facility_boot_e2e.mjs — 架空の2施設目で、全画面を最初から立ち上げる通しの試験（2026-12-08 新設・本人指示）
 *
 *   node check/facility_boot_e2e.mjs                 … 架空の2施設目（check/fixtures/facility-profile.alt3f.mjs）で (A)(B)(C) を通す
 *   node check/facility_boot_e2e.mjs --only A,C      … 段を絞る（直している間の確かめ用）
 *   node check/facility_boot_e2e.mjs --settle 1500  … 開いてから待つミリ秒（既定 1500）
 *   node check/facility_boot_e2e.mjs --profile check/fixtures/facility-profile.alt2f-nodc.mjs
 *                                                    … 別の架空の施設で通す（2026-12-13・施設の導入の演習）。(C) の確かめは施設情報の階・営業曜日から作る。
 *                                                      通所の無い施設は、メニューにデイの区分が無い・デイ利用表に帯・週間計画の一覧に通所の列が無いことを確かめる（2026-12-13）。「◇ 見え方」は合否に数えない）
 *
 * facility-swap.mjs（施設の差し替えの確かめ）は、ログインしていない・データの無い端末で開くだけなので、事務所向けの画面は覆い（SUAppGate）で
 * 止まり、階・営業曜日・事業所の分かれ道を通らない。この試験は、施設の導入手順書の段の順（何も入っていない端末 → ログイン・端末の用途・接続設定 → 各画面）で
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
 * ・導入の段の一覧（BOOT_STEPS）は docs/施設の導入手順書.md・docs/施設の導入チェック表.md と同じ id・順で、端末に入れる控えはその一覧から取る（2026-12-09）
 * ・訪問・通所の無い施設も形の確かめを通る（2026-12-13 代表者の決定）。通所の無い施設は --profile check/fixtures/facility-profile.alt2f-nodc.mjs で確かめる（訪問の無い施設の架空の材料はまだ無い・メニューの開く先の替え方は check/unit/menu_apps_test.js の 7）
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import { PAGES, EXTRA_PAGES, profileNames, displayNames, loadProfile, SAMPLE_PROFILE_FILE } from './facility-swap.mjs';
import * as F from './fixtures/flow.mjs';
import { BOOT_STEPS, seededStorage } from './facility-boot-steps.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
export const BOOT_PROFILE_FILE = path.join(HERE, 'fixtures', 'facility-profile.alt3f.mjs');

/* 導入の段の一覧（BOOT_STEPS）と、導入の後の端末に入れる控え（seededStorage）は facility-boot-steps.mjs に置く（手順書・チェック表と比べる試験も同じ一覧を読む・2026-12-09） */
export { BOOT_STEPS, seededStorage };

/* ── 架空の入居者（居室の先頭の数字が階） ──
   入居者マスタの記録は flow.mjs の12名を使い、居室だけ階の数で分けて置き直す（3階建てなら 101〜104・201〜204・301〜304） */
export function bootRecords(floorNos = [1, 2, 3]) {
  /* どの階にも1名以上入るように、順に階の数で分ける（3階建てなら4名ずつ・5階建てなら3・3・2・2・2名。2026-12-13 反証レビュー: 前は一番上の階が空になる階の数があった） */
  const recs = F.masterRecords();
  const n = {};
  return recs.map((r, i) => {
    const no = floorNos[Math.floor(i * floorNos.length / recs.length)];
    n[no] = (n[no] || 0) + 1;
    return { ...r, room: String(no * 100 + n[no]) };
  });
}
/* 週間計画: 通所は 日曜（6）・月曜（0）・水曜（2）。1名だけ営業曜日でない土曜（5）にも通所の予定を持つ（黙って落とさないかを見る）。
   dayOfWeek は 0=月..6=日（週間計画と同じ） */
export const SAT_ONLY_IDX = 9;   // 居室 302 の方
export function bootCareDb(records, { daycare = true, days = [0, 1, 2, 3, 4, 6] } = {}) {
  /* 通所の予定を置く曜日（0=月..6=日）。2施設目（日曜営業）は 日・月・水。ほかの施設は営業曜日の中から選ぶ（2026-12-13） */
  const pick = (want, k) => (days.includes(want) ? want : days[k % days.length]);
  const dA = pick(6, 0), dB = pick(0, 1), dC = pick(2, 2);
  const db = F.careDb(records);
  /* 通所の無い施設は、週間計画に通所の予定を置かない（訪問の予定だけ残す） */
  if (!daycare) { db.residents.forEach((r) => { r.events = r.events.filter((e) => e.serviceType !== 'daycare'); }); return db; }
  db.residents.forEach((r, i) => {
    const dc = (dow, tag) => ({ id: `fb${i}_${tag}`, dayOfWeek: dow, serviceType: 'daycare', category: '', startTime: '09:30', endTime: '16:00', detail: '機能訓練', notes: '', units: 0, bathing: dow === 6 });
    r.events = [dc(i % 2 ? dA : dB, 'a'), dc(dC, 'b')].concat(i === SAT_ONLY_IDX && !days.includes(5) ? [dc(5, 'sat')] : []);
  });
  return db;
}

/* 使い捨てのプロファイルは playwright の newContext（何も残らない文脈）で足りる。端末1台＝文脈1つ */
/* 偽物の答えに入れる今日（日本時間の YYYY-MM-DD） */
const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
async function makeEnv(browser, srv, { seeded, floorNos, daycare, dcIdx }) {
  const st = { master: F.createMaster(bootRecords(floorNos)), kv: F.createKv({ care_schedule_v2: bootCareDb(bootRecords(floorNos), { daycare, days: dcIdx }) }), sb: [], ext: [], errors: [], notes: [], unserved: [], tag: '' };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP', serviceWorkers: 'block' });
  if (seeded) {
    /* 導入の後の端末＝接続設定（入居者マスタ・統合同期）・端末の用途（事務所PC）・事務所のアカウントでログイン済み。最初の1回だけ入れる */
    await context.addInitScript((s) => {
      try {
        if (localStorage.getItem('__boot_seeded') === '1') return;
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
        localStorage.setItem('__boot_seeded', '1');
      } catch (e) { /* 端末の控えが使えない時は何もしない */ }
    }, seededStorage());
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
      /* 流れの試験の偽物（flow.mjs）が持たない口のうち、全画面を開くと呼ばれるものに空の答えを返す（形は各画面が読む形・中身は空） */
      const p = new URL(u).pathname;
      const EXTRA = {
        '/rest/v1/rpc/menu_get': { ok: true, role: 'office', config: null, name: '' },
        '/rest/v1/rpc/hv_list': { ok: true, visits: [], roster: [] },
        '/rest/v1/rpc/acc_list': { ok: true, reports: [], hospitals: [] },
        '/rest/v1/rpc/hy_list': { ok: true, rows: [], can_check: true, all: true },
        '/rest/v1/rpc/hv_med_list': { ok: true, rows: [] },
        '/rest/v1/rpc/tp_ai_consent_get': { ok: true, agreed: false, ver: '', at: '', n: 0 },
        '/rest/v1/rpc/eq_list': { ok: true, assets: [], events: [], vendors: [], places: [], fields: [] },
        '/rest/v1/rpc/kintai_clock_roster': { ok: true, staff: [] },
        '/rest/v1/rpc/kintai_clock_recent': { ok: true, items: [] },
        '/rest/v1/master_residents_care': [],
        '/rest/v1/master_sync_runs': [],
        '/functions/v1/su-report': { ok: true },
        '/rest/v1/rpc/device_config_get': {},
        /* 2026-12-12 以後に足された口（貼り薬の印・家族構成図の直しの候補・受診の注意の表）。空の答え（2026-12-13・施設の導入の演習で、今の main で (B) が4件落ちていた） */
        '/rest/v1/rpc/patch_due_count': { ok: true, ver: 1, today: TODAY, late: 0, todo: 0 },
        '/rest/v1/rpc/patch_due_list': { ok: true, ver: 1, today: TODAY, rows: [] },
        '/rest/v1/rpc/geno_fam_list': { ok: true, rows: [] },
        '/rest/v1/rpc/hv_alert_review_get': { ok: true, latest: null, other: null, can_decide: true },
        /* 2026-12-14〜15 に足された口（受診の薬の確定待ちの札・薬の見守り 統合 0218・0222）。空の答え（2026-12-16・反証レビューで (B) が3件落ちていると判明） */
        '/rest/v1/rpc/hv_med_stale_count': { ok: true, ver: 1, today: TODAY, n: 0, wait: 0 },
        '/rest/v1/rpc/med_watch_count': { ok: true, ver: 1, today: TODAY, concern: 0 },
        '/rest/v1/rpc/med_watch_list': { ok: true, ver: 1, today: TODAY, rows: [], can_decide: true },
        '/rest/v1/rpc/med_watch_review_get': { ok: true, can_decide: true, latest: null, other: null },
        /* 2026-12-16〜23 に足された口（記録の完成度・設定の任された人・服薬情報提供書・証の期限・手当ての記録・救急の紙・出来事・話して残す）。
           空の答え（形は共通 DB の移行 統合 0227・0232・0233・0238・0244・0245・0249・0250 と画面が読む形・2026-12-23。今の main で (B) が11件落ちていた） */
        '/rest/v1/rpc/rc_month_get': { ok: true, ver: 1, ym: TODAY.slice(0, 7), months: [] },
        '/rest/v1/rpc/rc_month_put': { ok: true, ym: TODAY.slice(0, 7), roles: { office: { t: 0, f: 0 }, nurse: { t: 0, f: 0 }, admin: { t: 0, f: 0 } } },
        /* 顔写真の同意。名簿より帳票の控えが後に届いた時だけ呼ばれる（順番しだいで落ちないように・反証レビュー） */
        '/rest/v1/rpc/res_photo_consent_get': { ok: true, rows: [] },
        '/rest/v1/rpc/kintai_set_can': { ok: true, can: false },
        '/rest/v1/rpc/kintai_rejects_get': { ok: true, rows: [] },
        '/rest/v1/rpc/med_trace_month': { ok: true, ver: 1, today: TODAY, months: [] },
        '/rest/v1/rpc/res_ins_count': { ok: true, ver: 1, over: 0, d30: 0, d60: 0 },
        '/rest/v1/rpc/res_paper_count': { ok: true, ver: 1, due: 0, teikyo: 0 },
        '/rest/v1/rpc/res_cert_app_count': { ok: true, ver: 1, todo: 0, late: 0 },
        /* 2026-12-26 に足された口（委員会・研修・訓練 統合 0269 と、同じ画面が読む委員会の会議の記録 統合 0259）。空の答え（形は移行と画面が読む形） */
        /* 入居者一覧表（2026-12-28）: 歯科の名前と受ける方の設定（まだ登録の無い施設） */
        '/rest/v1/rpc/res_list_cfg_get': { ok: true, ver: 1, rev: 0, a: '', b: '', ids: [] },
        '/rest/v1/rpc/res_list_types_get': { ok: true, ver: 1, rows: [] },
        '/rest/v1/rpc/anp_list': { ok: true, rows: [], files: [] },
        '/rest/v1/rpc/anp_staff': { ok: true, rows: [], committees: [], externals: {} },
        '/rest/v1/rpc/anp_put': { ok: true, rev: 1, at: TODAY + 'T00:00:00Z' },
        '/rest/v1/rpc/anp_badge': { ok: true, over: 0, staff: 0, asOf: null },
        '/rest/v1/rpc/cmt_meet_list': { ok: true, rows: [] },
        '/rest/v1/rpc/res_svc_count': { ok: true, ver: 1, n: 0 },
        '/rest/v1/rpc/ww_act_list': { ok: true, rows: [] },
        '/rest/v1/rpc/fs_emg_miss_count': { ok: true, ver: 1, today: TODAY, n: 0, total: 0 },
        '/rest/v1/rpc/res_event_list': { ok: true, ver: 1, today: TODAY, rows: [] },
        '/rest/v1/rpc/res_event_due': { ok: true, n: 0, by: {} },
        '/rest/v1/rpc/vn_list': { ok: true, waiting: 0, oldest: null, failed: [], items: [], people: [] },
        /* 2026-12-25 にメニューの大事な6つが読むようになった口（今日のデイ・今日の出勤）。空の答え（今の main で (B) が2回とも落ちていた） */
        '/rest/v1/rpc/daycare_plan': [],
        '/rest/v1/rpc/carelog_shift_duty': { mode: 'live', staff: [], symbols: [], months: {} },
        '/rest/v1/acc_reports': [],
        '/rest/v1/master_residents': [],
      };
      /* 表を読むだけの要求（rpc でない GET）で偽物が持たない表は、空の表で答える（写しの見比べ・設備の添付の数など。空の時の画面を見る） */
      const SBH = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
      if (!Object.prototype.hasOwnProperty.call(EXTRA, p) && /^\/rest\/v1\/(?!rpc\/)[a-z0-9_]+$/.test(p) && /^(GET|HEAD)$/.test(route.request().method()) && p !== '/rest/v1/allowed_accounts') return route.fulfill({ status: 200, contentType: 'application/json', headers: SBH, body: '[]' });
      if (Object.prototype.hasOwnProperty.call(EXTRA, p)) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(EXTRA[p]) });
      /* 偽物が答えない口（404）は数える。画面が行き止まりのまま合格しないように（2026-12-08 反証レビュー） */
      const ful = route.fulfill.bind(route);
      route.fulfill = (o) => { if (o && o.status === 404) st.unserved.push((st.tag ? st.tag + ' ' : '') + p); return ful(o); };
      return sb(route);
    }
    /* 移転の案内（kotowaza-jiten.html）が移転先へ移る画面の読み込みは、案内の役目そのもの＝外への通信に数えない（止めるだけ） */
    if (st.tag === 'kotowaza-jiten.html' && route.request().resourceType() === 'document') return route.abort('blockedbyclient');
    st.ext.push(route.request().method() + ' ' + u.slice(0, 120));
    return route.abort('blockedbyclient');
  });
  context.on('page', (page) => {
    page.on('pageerror', (e) => st.errors.push((st.tag ? st.tag + ': ' : '') + String(e && e.message).slice(0, 200)));
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy/.test(m.text())) st.errors.push((st.tag ? st.tag + ': ' : '') + 'CSP で止まった: ' + m.text().slice(0, 100));
      /* 画面が su-errors に記録したエラー（自動の報告・記録）も数える。捕まえた例外は pageerror に出ないため */
      else if (/^\[su-errors\]/.test(m.text())) st.notes.push((st.tag ? st.tag + ': ' : '') + m.text().slice(0, 140));
    });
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
  /* 知らない段の名前だけを渡すと、1件も確かめずに合格になる（2026-12-08 反証レビュー）。止めて終了コード 2 */
  if (ONLY && !ONLY.every((x) => ['A', 'B', 'C'].includes(x))) { console.log('--only に知らない段があります（A・B・C から選ぶ）: ' + ONLY.join(',')); process.exit(2); }
  let pass = 0, fail = 0;
  const t = (name, ok, info) => {
    if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 400))); }
  };

  const PROFILE_FILE = args.profile && args.profile !== 'true' ? path.resolve(String(args.profile)) : BOOT_PROFILE_FILE;
  const profile = await loadProfile(PROFILE_FILE);
  const sample = await loadProfile(SAMPLE_PROFILE_FILE);
  const sampleNames = profileNames(sample);
  const wantFacility = profile.facilityName;
  const ALL = [...PAGES, ...EXTRA_PAGES];
  const floorLabels = profile.floors.map((f) => f.label);
  const floorNos = profile.floors.map((f) => f.no);
  const recs = bootRecords(floorNos);
  /* 一番上の階（3階建てなら東三階）とその階の方。区画の確かめは施設情報の階から作る（2026-12-13） */
  const topFloor = profile.floors.reduce((a, f) => (f.no > a.no ? f : a));
  const topLabel = topFloor.label;
  const third = recs.filter((r) => r.room.startsWith(String(topFloor.no)));
  const satOnly = recs[SAT_ONLY_IDX];
  /* 通所の営業曜日（書いていなければ月〜土）。通所の無い施設は null */
  const DOW = ['月', '火', '水', '木', '金', '土', '日'];
  const dcOffice = (profile.offices || []).find((o) => o && o.kind === '通所') || null;
  const dcDays = dcOffice ? DOW.filter((d) => (Array.isArray(dcOffice.days) && dcOffice.days.length ? dcOffice.days : DOW.slice(0, 6)).includes(d)) : null;
  const envOpt = { floorNos, daycare: !!dcOffice, dcIdx: dcDays ? dcDays.map((d) => DOW.indexOf(d)) : undefined };
  /* 「既定の階の名前（１階・２階）が出ない」の確かめは、施設の階の名前（本館１階・１階 など）を除いた文字で見る（2026-12-13 反証レビュー） */
  const noLabels = (txt) => floorLabels.reduce((a, l) => a.split(l).join(''), String(txt || ''));
  let looks = 0;
  const look = (name, v) => { looks++; console.log('  ◇ 見え方 ' + name + '  → ' + JSON.stringify(v).slice(0, 300)); };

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
  console.log(`施設の立ち上げの通し試験: 配った施設情報 ${path.relative(ROOT, PROFILE_FILE)}（${wantFacility}・${profile.floors.length}階建て・${dcDays ? '通所の営業曜日 ' + dcDays.join('') : '通所なし'}）／${ALL.length} 画面`);

  /* (B) で、決まりどおり手前で止まる画面（施設情報の分かれ道まで届かない）。合格には数えず「△ 未確認」と理由を出す。
     ここに無い画面が記録したエラー・偽物が答えない口は不合格（2026-12-08 反証レビュー）。止まり方が変わったら（別のエラー）不合格 */
  const EXPECTED_STOP = {
    'resident-list.html': { re: /入居者一覧表：名簿の読み込み: 名簿の読み先が使えません/, why: '入居者マスタを新しい保存先へ切り替える前の施設では、入居者一覧表は名簿を読まず、断りだけを出す（切り替えのスイッチは切）' },
    'hospital-visit.html': { re: /受診連絡：Error: nogas（hv:名簿）/, why: '入居者マスタを新しい保存先へ切り替える前の施設では、受診連絡は名簿を読まない（決まり・切り替えのスイッチは切）' },
    'accident-report.html': { re: /事故報告書：Error: nogas（acc:名簿）/, why: '入居者マスタを新しい保存先へ切り替える前の施設では、事故報告書は名簿を読まない（決まり・切り替えのスイッチは切）' },
    'kintai.html': { re: /勤怠管理：check fixture: not served（kintai:読み込み）|\/rest\/v1\/rpc\/kintai_month_get/, why: '月の勤怠（kintai_month_get）の偽物がこの試験に無い（形が大きいため・勤怠の試験は check/unit/kintai_* が持つ）' },
    'shadow-check.html': { re: /\/rest\/v1\/rpc\/([a-z]+_shadow_status|patch_get|kv_get)$/, why: '写しの見比べは、種類ごとの写しの状態の口の偽物がこの試験に無い（管理者の点検の画面・施設情報で分かれる所は無い）' },
  };
  let pending = 0;

  /* 全画面を順に開く（A と B で共通） */
  async function sweep(env, label, { checkDefaultFloors }) {
    for (const pg of ALL) {
      env.st.tag = pg.file;
      const n0 = env.st.errors.length, m0 = env.st.notes.length, u0 = env.st.unserved.length;
      const page = await env.context.newPage();
      let s = null, openErr = null;
      try {
        await page.goto(srv.url + '/' + pg.file, { waitUntil: 'load', timeout: 30000 });
        await page.waitForFunction(() => { const Fa = window.SUFacility; return !Fa || typeof Fa.ready !== 'function' || Fa.ready(); }, null, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(settle);
        s = await seen(page);
      } catch (e) { openErr = String(e.message || e).split('\n')[0].slice(0, 160); }
      await page.close().catch(() => {});
      const errs = env.st.errors.slice(n0), notes = env.st.notes.slice(m0), uns = env.st.unserved.slice(u0);
      const found = s ? sampleNames.filter((x) => s.all.includes(x)) : [];
      const bad = [];
      if (openErr) bad.push('開けない: ' + openErr);
      if (errs.length) bad.push('画面のエラー ' + errs.length + '件: ' + errs.slice(0, 2).join(' / '));
      if (found.length) bad.push('見本の名前: ' + found.join('、'));
      const ex = checkDefaultFloors ? EXPECTED_STOP[pg.file] : null;
      const left = (arr) => ex ? arr.filter((x) => !ex.re.test(x)) : arr;
      const notesL = left(notes), unsL = left(uns);
      if (checkDefaultFloors && notesL.length) bad.push('画面が記録したエラー ' + notesL.length + '件: ' + notesL.slice(0, 2).join(' / '));
      if (checkDefaultFloors && unsL.length) bad.push('偽物が答えない口 ' + unsL.length + '件: ' + [...new Set(unsL)].slice(0, 3).join(' / '));
      if (ex && bad.length === 0) {
        /* 決まりどおり止まったことを確かめる（止まらずに進んだ・別の止まり方なら表を直す） */
        if (notes.length + uns.length === 0) { t(`${label} ${pg.title}（${pg.file}）: 表では手前で止まるはずが止まらなかった（表を直す）`, false); continue; }
        pending++; console.log(`  △ ${label} ${pg.title}（${pg.file}）未確認: ${ex.why}`); continue;
      }
      if (s && pg.reads && s.read !== wantFacility) bad.push('読んだ施設名が違う（' + (s.read == null ? '読めていない' : '別の施設') + '）');
      /* 見本と同じ既定の階の名前（１階・２階）。配った施設は 東一階 などなので、画面に出たら施設情報を通らずに書いた階の名前 */
      if (s && checkDefaultFloors) { const df = ['１階', '２階'].filter((x) => noLabels(s.visible).includes(x)); if (df.length) bad.push('既定の階の名前が見える: ' + df.join('、')); }
      if (process.env.BOOT_DEBUG && uns.length) console.log('    口:', [...new Set(uns)].join(' '));
      t(`${label} ${pg.title}（${pg.file}）`, bad.length === 0, bad);
    }
    t(`${label} 横取りしていない外への通信なし`, env.st.ext.length === 0, [...new Set(env.st.ext)].slice(0, 5));
  }

  try {
    if (want('A')) {
      console.log('\n— (A) 何も入っていない端末で全画面を開く —');
      const env = await makeEnv(browser, srv, { seeded: false, ...envOpt });
      try { await sweep(env, '(A)', { checkDefaultFloors: false }); } finally { await env.context.close(); }
    }
    if (want('B')) {
      console.log('\n— (B) 導入の後の端末（接続先・事務所PC・ログイン済み・架空データ）で全画面を開く —');
      const env = await makeEnv(browser, srv, { seeded: true, ...envOpt });
      try { await sweep(env, '(B)', { checkDefaultFloors: true }); } finally { await env.context.close(); }
    }
    if (want('C')) {
      console.log('\n— (C) 施設情報で変えた所（階・事業所・営業曜日）が画面に効いている —');
      const env = await makeEnv(browser, srv, { seeded: true, ...envOpt });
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
        const topDown = [...floorLabels].map((l, i) => ({ l, no: profile.floors[i].no })).sort((a, b) => b.no - a.no).map((x) => x.l);
        const dayIdx = dcDays ? dcDays.map((d) => DOW.indexOf(d)) : null;
        if (!dcDays) {
          /* 通所の無い施設（2026-12-13 代表者の決定「通所・訪問の無い施設も導入できるようにする」）: 開いた時に「通所の事業所がありません」の帯を出す */
          const band = await waitFor(() => page.evaluate(() => { const b = document.getElementById('dcrNoDc'); return b && !b.hidden && b.offsetParent !== null ? b.textContent.trim() : null; }));
          t('デイ利用表（通所なし）: 「通所の事業所がありません」の帯が出る', !!band && band.includes('通所の事業所がありません'), band);
        } else {
          t('デイ利用表: 名簿が出る', !!roster, roster);
          t('デイ利用表: 「通所の事業所がありません」の帯は出ない', await page.evaluate(() => { const b = document.getElementById('dcrNoDc'); return !!b && b.hidden; }));
        }
        if (roster && dcDays) {
          const fl = [...new Set(roster.floors)];
          t('デイ利用表: 階の区画は ' + topDown.join('・') + ' の順（上の階から）', JSON.stringify(fl.filter((x) => floorLabels.includes(x))) === JSON.stringify(topDown), fl);
          t('デイ利用表: 既定の階の名前（１階・２階）の区画が無い', !fl.some((x) => !floorLabels.includes(x) && /^[１２]階$/.test(x)), fl);
          t('デイ利用表: ' + topFloor.no + '階の方（' + third.length + '名）は ' + topLabel + ' の区画にいる', third.every((r) => roster.byName[r.name] === topLabel), third.map((r) => [r.name, roster.byName[r.name]]));
          if (!dcDays.includes('土')) t('デイ利用表（利用表タブ）: 曜日の列に' + (dcDays.includes('日') ? '日曜があり、' : '') + '営業曜日でない土曜は予定のある方がいるので列を足して出す（黙って落とさない）', dcDays.every((d) => roster.days.includes(d)) && roster.days.includes('土'), roster.days);
        }
        /* 一覧表（デイ利用者一覧表）: 営業曜日だけ（日曜あり・土曜なし） */
        if (dcDays) {
        await page.click('button[role="tab"][data-sc="sc-daylist"]');
        const daylist = await waitFor(() => page.evaluate(() => {
          const sc = document.getElementById('sc-daylist');
          if (!sc) return null;
          const txt = sc.innerText || '';
          const heads = Array.from(sc.querySelectorAll('thead th')).map((th) => th.textContent.trim()).filter((x) => /^[月火水木金土日]$/.test(x));
          return heads.length ? { heads, txt: txt.slice(0, 4000) } : null;
        }));
        t('デイ利用者一覧表: 曜日の列は営業曜日（' + dcDays.join('') + (dcDays.includes('土') ? '' : '・土曜なし') + '）', daylist && JSON.stringify(daylist.heads.slice(0, dcDays.length)) === JSON.stringify(dcDays) && daylist.heads.every((h) => dcDays.includes(h)), daylist && daylist.heads);
        if (profile.daycareNotes && profile.daycareNotes.lunchPlace) t('デイ利用者一覧表: 昼食の場所の呼び名（daycareNotes の lunchPlace＝' + profile.daycareNotes.lunchPlace + '）が出る', daylist && daylist.txt.includes(profile.daycareNotes.lunchPlace), daylist && daylist.txt.slice(0, 200));
        }
        await page.close();

        /* メニュー: 通所の無い施設ではデイの区分（デイ利用表・計画書・ケアログのデイ）を出さない（2026-12-13 代表者の決定） */
        env.st.tag = 'index.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
        const menu = await waitFor(() => page.evaluate(() => {
          const F = window.SUFacility;
          if (!F || !F.ready() || !document.querySelector('#menu a.tile')) return null;
          return { dcSec: !!document.getElementById('sec-daycare'), dcr: !!document.querySelector('#menu a.tile[href="daycare-roster.html"]'), tp: !!document.querySelector('#menu a.tile[href="training-plan.html"]'), cs: !!document.querySelector('#menu a.tile[href="care-schedule.html"]') };
        }));
        if (dcDays) t('メニュー: デイの区分とデイ利用表が出る（通所のある施設）', !!menu && menu.dcSec && menu.dcr, menu);
        else t('メニュー（通所なし）: デイの区分・デイ利用表・計画書が出ない・週間計画は出る', !!menu && !menu.dcSec && !menu.dcr && !menu.tp && menu.cs, menu);
        await page.close();

        /* 週間計画の利用者一覧（横断一覧）: 通所の曜日の列が営業曜日（日曜あり・土曜なし）・日曜の予定に○（2026-12-08） */
        env.st.tag = 'care-schedule.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/care-schedule.html', { waitUntil: 'load' });
        await page.waitForFunction(() => { const Fa = window.SUFacility; return !Fa || typeof Fa.ready !== 'function' || Fa.ready(); }, null, { timeout: 8000 }).catch(() => {});
        const csDb = bootCareDb(recs, { daycare: !!dcDays, days: dayIdx || undefined });
        const sunUser = csDb.residents.find((r) => r.events.some((e) => e.serviceType === 'daycare' && dayIdx && dayIdx.includes(e.dayOfWeek) && e.dayOfWeek === (dayIdx.includes(6) ? 6 : dayIdx[0]))) || csDb.residents[0];
        const sunDay = dayIdx && dayIdx.includes(6) ? '日' : (dcDays ? dcDays[0] : null);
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
        if (dcDays) {
          t('週間計画（利用者一覧）: 通所の曜日の列は営業曜日（' + dcDays.join('') + (dcDays.includes('土') ? '' : '・土曜なし') + '）', !!rl && rl.heads.join('') === dcDays.join(''), rl && rl.heads);
          t('週間計画（利用者一覧）: ' + sunDay + '曜に通う方の' + sunDay + '曜の列に○', !!rl && rl.cells[rl.heads.indexOf(sunDay)] === '○', rl);
        } else t('週間計画（利用者一覧・通所なし）: 通所の曜日の列が無い（2026-12-13）', !!rl && rl.heads.length === 0 && rl.cells.length === 0, rl);
        t('週間計画（利用者一覧）: 行の桁と見出しの桁がそろう', !!rl && rl.all === rl.headAll, rl && [rl.all, rl.headAll]);
        await page.close();

        /* フェイスシート（一覧）: 階の区画に 東三階 */
        env.st.tag = 'facesheet.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/facesheet.html', { waitUntil: 'load' });
        await page.click('button.vtab[data-v="fl2"]');
        const fsTxt = await waitFor(() => page.evaluate((nm) => { const s = document.body.innerText || ''; return s.includes(nm) && s.includes('入居者') ? s : null; }, third[0].name));
        t('フェイスシート（階別）: ' + floorLabels.join('・') + ' の区画がある', !!fsTxt && floorLabels.every((l) => fsTxt.includes(l + '入居者')), fsTxt && fsTxt.slice(0, 300));
        /* 3階の方が全員 東三階 の区画（.rsec の見出しに「東三階入居者」）に入り、階未設定・その他（.rsec.nofloor）に1人もいない（2026-12-08 反証レビュー: 前の確かめは見出しの子の数で空振りしていた） */
        const fs3 = await page.evaluate(([names, top]) => {
          const secs = [...document.querySelectorAll('.rsec')];
          const sec3 = secs.find((x) => { const h = x.querySelector('h3'); return h && h.textContent.includes(top + '入居者'); });
          const nof = secs.filter((x) => x.classList.contains('nofloor')).map((x) => x.textContent).join('\n');
          return { secs: secs.length, in3: sec3 ? names.filter((n) => sec3.textContent.includes(n)).length : -1, inNo: names.filter((n) => nof.includes(n)).length };
        }, [third.map((r) => r.name), topLabel]);
        t('フェイスシート（階別）: ' + topFloor.no + '階の方は全員 ' + topLabel + ' の区画に入る（階未設定・その他に落ちない）', fs3.secs > 0 && fs3.in3 === third.length && fs3.inNo === 0, fs3);
        t('フェイスシート（階別）: 既定の階の名前（１階・２階）が出ない', !!fsTxt && !/[１２]階/.test(noLabels(fsTxt)), fsTxt && (noLabels(fsTxt).match(/.{0,10}[１２]階.{0,10}/) || [''])[0]);
        const a4Probe = () => page.evaluate(async () => {
          if (typeof a4EnsureDayMap !== 'function' || typeof dayUseHtml !== 'function') return { err: '関数が無い' };
          await a4EnsureDayMap();
          const m = window.a4DayMap || (typeof a4DayMap !== 'undefined' ? a4DayMap : null);
          if (!m) return { err: '記録が読めない' };
          let sun = null, sat = null;
          for (const k of Object.keys(m.byMid)) { const r = m.byMid[k]; if (!sun && r.days[6]) sun = { id: k, name: r.name }; if (!sat && r.days[5]) sat = { id: k, name: r.name }; }
          return { days: (typeof a4DcDays_ === 'function') ? a4DcDays_() : null, sun: sun && dayUseHtml(sun), sat: sat && dayUseHtml(sat), satRaw: sat && JSON.stringify(m.byMid[sat.id].days) };
        });
        /* デイ利用日の確かめ（営業曜日に日曜があり土曜が無い施設の時だけ・ほかの施設は見え方を出す） */
        const a4Check = (label, r) => {
          if (dcDays && dayIdx.includes(6) && !dayIdx.includes(5)) {
            t(label + '（デイ利用日）: 曜日は営業曜日（' + dcDays.join('') + '）', !!r.days && JSON.stringify(r.days) === JSON.stringify(dayIdx), r);
            t(label + '（デイ利用日）: 日曜に通う方は日曜の時間帯が出る', !!r.sun && /日 <b>/.test(r.sun), r);
            t(label + '（デイ利用日）: 土曜の予定は出さない（営業曜日でない）', !!r.sat && !/土 <b>/.test(r.sat), r);
          } else if (dcDays) t(label + '（デイ利用日）: 曜日は営業曜日（' + dcDays.join('') + '）', !!r.days && JSON.stringify(r.days) === JSON.stringify(dayIdx), r);
          else t(label + '（デイ利用日・通所なし）: 通所の予定が無いので日曜・土曜の方は出ない（欄は空）', !!r && !r.err && r.sun == null && r.sat == null, r);
        };
        const fsA4 = await a4Probe();
        a4Check('フェイスシート', fsA4);
        await page.close();

        /* 入居者マスタ: 階の一覧に 東三階 */
        env.st.tag = 'resident-master.html';
        page = await env.context.newPage();
        await page.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
        await page.waitForSelector(`.rrow[data-id="${third[0].id}"]`, { timeout: 15000 }).catch(() => {});
        t('入居者マスタ: ' + topFloor.no + '階の方が名簿に出る', (await page.evaluate(() => document.body.innerText || '')).includes(third[0].name));
        /* 食形態の「配布用」（mf）はボタンが無く、食形態の画面の中から移る＝画面の切り替えの関数（setView）で開く */
        const rmView = async (v, ok) => { if (await page.$(`button.vtab[data-v="${v}"]`)) await page.click(`button.vtab[data-v="${v}"]`); else await page.evaluate((x) => window.setView(x), v); return waitFor(() => page.evaluate((src) => { const s = document.body.innerText || ''; return new Function('s', 'return ' + src)(s) ? s : null; }, ok)); };
        const rmFl = await rmView('fl2', 's.includes(' + JSON.stringify(topLabel + '入居者') + ')');
        t('入居者マスタ（階別）: ' + floorLabels.join('・') + ' の区画がある', !!rmFl && floorLabels.every((l) => rmFl.includes(l + '入居者')), rmFl && rmFl.slice(0, 300));
        t('入居者マスタ（階別）: 既定の階の名前（１階・２階）が出ない', !!rmFl && !/[１２]階/.test(noLabels(rmFl)));
        const rmMf = await rmView('mf', 's.includes(' + JSON.stringify('［' + topLabel + '］') + ')');
        t('入居者マスタ（食形態一覧）: 階の見出しに' + topDown.map((l) => '［' + l + '］').join(''), !!rmMf && floorLabels.every((l) => rmMf.includes('［' + l + '］')), rmMf && rmMf.slice(0, 300));
        /* 居室一覧の紙は roomPlan の鍵ごとに1枚・題は roomPlan の title をそのまま出す（題の書き方は施設ごとに違う・2026-12-13 反証レビュー） */
        const rpTitles = Object.values(profile.roomPlan || {}).filter((x) => x && typeof x === 'object' && typeof x.title === 'string' && x.title).map((x) => x.title);
        if (rpTitles.length) {
        const rmRoom = await rmView('room', 's.includes(' + JSON.stringify(rpTitles[rpTitles.length - 1]) + ')');
        t('入居者マスタ（居室一覧）: 間取り（roomPlan）の' + rpTitles.length + '枚の図が題のとおりに出る', !!rmRoom && rpTitles.every((x) => rmRoom.includes(x)), rmRoom && rmRoom.slice(0, 300));
        /* デイ利用日（A4 様式・詳細）: 曜日は通所の営業曜日（日曜営業・土曜休み）。週間計画の偽物から取った記録で、日曜の時間帯が出て土曜は出ない */
        }
        const rmA4 = await a4Probe();
        a4Check('入居者マスタ', rmA4);
        /* 居室一覧の紙は間取りの階の数だけ採寸し、全部を同じ文字の大きさにする（2026-12-08・以前は1階・2階の2枚だけを測っていた） */
        /* 採寸の結果の割合（--rpk）が3階分の紙の全部に入る（前は2階分の決め打ちで、3階の紙には入らなかった）。
           返り値の size は全部の紙で同じ値を返すので確かめにならない（2026-12-08 反証レビュー）＝紙そのものに付いた値を見る */
        if (rpTitles.length) {
        const rmFit = await page.evaluate(() => { try { window.fitRoomSheets(); return [...document.querySelectorAll('.rp-sheet[id^="roomSheet_"]')].map((sh) => sh.style.getPropertyValue('--rpk')); } catch (e) { return 'err:' + e.message; } });
        t('入居者マスタ（居室一覧）: 採寸の割合が' + rpTitles.length + '枚の紙の全部に入る', Array.isArray(rmFit) && rmFit.length === rpTitles.length && rmFit.every((x) => x !== '' && x === rmFit[0]), rmFit);
        }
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
  console.log(`\nまとめ: 合格 ${pass}／不合格 ${fail}${pending ? '／未確認 ' + pending + '（△ の理由）' : ''}${looks ? '／見え方 ' + looks + '（◇・合否に数えない）' : ''}`);
  process.exit(fail ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
