/* check/facesheet_aud_e2e.mjs — フェイスシートの「渡す相手」（社内用・ケアマネ用・ご家族用）と「渡した控え」を、本物の画面と架空の方で通して確かめる
 * （本人指示 2026-12-20・ケアマネ用は社内用と同じ中身で余白の印だけ＝代表者の決定 2026-12-20）
 *
 *   node check/facesheet_aud_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること（共通 DB の fs_handout_list・fs_handout_put・fs_handout_void は、この試験の中の偽物＝メモリの表で答える）:
 *   1. 欄ごとに固有の目印の文字を入れた架空の方を、「印刷」「全体を印刷」のボタンから、印刷メディアで beforeprint を起こして刷り、紙に見える文字を集める。
 *      ご家族用: 医療・服薬・既往の目印が0件（サマリ・安全上の注意の帯の再掲も）／残す目印は全部ある。ケアマネ用・社内用: 全部ある
 *      印（data-fs-aud-part）が「全体」とカテゴリのタブの両方に付いている。ご家族用の「印刷」では欄が全部外れた紙（医療・服薬）の枠も出ない。
 *      本物の PDF（page.pdf・Chrome が beforeprint を起こす）でも、ご家族用で医療の目印が出ない（pdftotext がある時）
 *   2. 状態が漏れない: 刷った後の DOM は刷る前と同じ。ご家族用で刷った後に社内用で刷ると、最初から社内用で刷った時と同じ。
 *      ケアマネ用は刷っている間も #viewBox・#hlBand が社内用と同じ
 *   3. 本人の「印刷しない欄」がある方: 版と重なっても、刷った後に本人の印（.nop-tag・data-nop）が残り、版の分だけ消える
 *   4. 伏せている間に薬効辞書が遅れて届いても（fsMdPatch_）、薬の目印が見えない
 *   5. 別の方を開く・一覧へ戻る・読み込み直すと社内用へ戻る。localStorage・sessionStorage・IndexedDB に種類・控え・番号が残らない
 *   6. 渡した控え: 開くたびに list を1回・put で記録→一覧に出る・同じ日は「記録済み」・取り消しは確かめてから・関数が無い時は出ない・失敗の文・
 *      遅れて届いた前の方の答えを出さない・現場の端末とログインしていない端末では rpc を1本も呼ばない
 *   7. iPhone の幅（375px と 表示200%＝snap.mjs の ph200 と同じ 195px）で、事務所と現場の両方・全タブ: ページが横に送られない・
 *      詳細の表（table・.row-cells・.sheet）が幅を超えない・見えている押す所が 44×44px 以上
 *   8. 紙の余白の印（style#fsAudPage・左上の箱）は、ケアマネ用・ご家族用の印刷の間だけあり、社内用では無く、後で外れる
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { startServer, parseArgs, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/facesheet.mjs';

const { chromium } = loadPlaywright();
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };

const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
/* ── 架空の方（目印は実在しない語） ── */
const KEEP = {   /* ご家族用でも残す */
  preferredName: 'ﾒｼﾞﾙｼ呼称', careHints: 'ﾒｼﾞﾙｼ対応', mealForm: 'ﾒｼﾞﾙｼ食形態', mealStaple: 'ﾒｼﾞﾙｼ主食', mealNote: 'ﾒｼﾞﾙｼ食備考',
  commMethod: 'ﾒｼﾞﾙｼ意思疎通', personality: 'ﾒｼﾞﾙｼ性格', lifeHistory: 'ﾒｼﾞﾙｼ生活歴', values: 'ﾒｼﾞﾙｼ価値観',
  wishSelf: 'ﾒｼﾞﾙｼ本人意向', wishFamily: 'ﾒｼﾞﾙｼ家族意向', goal: 'ﾒｼﾞﾙｼ目標', transfer: 'ﾒｼﾞﾙｼ移乗', careOffice: 'ﾒｼﾞﾙｼ居宅',
  careManager: 'ﾒｼﾞﾙｼケアマネ', insurer: 'ﾒｼﾞﾙｼ保険者', preAdmission: 'ﾒｼﾞﾙｼ入居前',
};
const HIDE = {   /* ご家族用で出さない（医療・服薬・既往） */
  hospital: 'ﾒｼﾞﾙｼ病院', doctor: 'ﾒｼﾞﾙｼ主治医', pharmacy: 'ﾒｼﾞﾙｼ薬局', sideEffects: 'ﾒｼﾞﾙｼ副作用', pastHistory: 'ﾒｼﾞﾙｼ既往自由',
  allergy: 'ﾒｼﾞﾙｼアレルギー', infections: 'ﾒｼﾞﾙｼ感染症', medicalCare: 'ﾒｼﾞﾙｼ医療処置', vaccinations: 'ﾒｼﾞﾙｼ予防接種', disclosure: 'ﾒｼﾞﾙｼ告知',
  medsRegular: 'ﾒｼﾞﾙｼ定期薬', medsPrn: 'ﾒｼﾞﾙｼ頓服', formAdjust: 'ﾒｼﾞﾙｼ剤形', medRefusal: 'ﾒｼﾞﾙｼ服薬拒否', highRiskMeds: 'ﾒｼﾞﾙｼ注意薬',
  psychHistory: 'ﾒｼﾞﾙｼ精神既往',
  /* 本人指示 2026-12-20 で足した伏せる物（認知症の種類は前は KEEP にあった＝本人指示で伏せる側へ移した） */
  dementiaType: 'ﾒｼﾞﾙｼ認知種類', cogScore: 'ﾒｼﾞﾙｼ認知点', dnar: 'ﾒｼﾞﾙｼDNAR', pressureUlcer: 'ﾒｼﾞﾙｼ褥瘡',
};
const HIDE_EXTRA = ['ﾒｼﾞﾙｼ夜間補足', '入院中', '認知症の種類', 'HDS-R/MMSE', 'DNAR', '褥瘡', 'ﾒｼﾞﾙｼ既往名', 'ﾒｼﾞﾙｼ既往病院', 'ﾒｼﾞﾙｼ臨時薬', 'ﾒｼﾞﾙｼ医療経過', 'ﾒｼﾞﾙｼ経過医', '服薬管理', 'ﾒｼﾞﾙｼ睡眠薬', '睡眠薬使用有'];
const KEEP_EXTRA = ['認知症自立度', 'ﾒｼﾞﾙｼ行動補足', 'ﾒｼﾞﾙｼACP', 'ﾒｼﾞﾙｼ支援経過', 'ﾒｼﾞﾙｼ家族名', 'ﾒｼﾞﾙｼ家族住所', '000-0000-9001', '見本 目子', '夜間の状態', '良眠', '不眠'];
const LEGACY = 'ﾒｼﾞﾙｼ移行前';   /* 移行前の記載は今もどの紙にも出ない（画面だけ）。画面には出ることだけを見る */
function person(id, name, extra) {
  return Object.assign({
    id, masterId: id, name, kana: 'ミホン メコ', room: id === 'A01' ? '103' : '104', gender: '女', careLevel: '要介護2', active: true,
    updatedAt: '2026-01-01T09:00:00+09:00', birthDate: '1940-02-03', admissionDate: '2024-04-01', dischargeDate: '',
    height: '150', weight: '45.0', bloodType: 'A',
    diseases: [{ name: 'ﾒｼﾞﾙｼ既往名', onset: '2020', hospital: 'ﾒｼﾞﾙｼ既往病院' }],
    medsPastLog: [{ date: '2025-11-01', text: 'ﾒｼﾞﾙｼ臨時薬' }],
    medicalSupportLog: [{ date: '2025-11-02', text: 'ﾒｼﾞﾙｼ医療経過', doctor: 'ﾒｼﾞﾙｼ経過医', clinic: 'ﾒｼﾞﾙｼ経過院' }],
    supportLog: [{ date: '2025-12-01', text: 'ﾒｼﾞﾙｼ支援経過' }],
    currentDiseases: LEGACY,
    medLevel: '一部介助', medExists: '有',
    /* 夜間の状態: 睡眠薬使用有と薬剤名（ご家族用で伏せる）と、ほかの項目（残す） */
    night: { sleepMed: true, good: true, note: 'ﾒｼﾞﾙｼ夜間補足' }, nightSleepMed: 'ﾒｼﾞﾙｼ睡眠薬',
    /* 行動・心理症状の補足と ACP は残す（夜間の補足・DNAR と取り違えないかの対照） */
    bpsd: { unrest: true, note: 'ﾒｼﾞﾙｼ行動補足' }, acp: 'ﾒｼﾞﾙｼACP', hospitalized: true,
    rhythm: { wake: '06:30', breakfast: '07:30', sleep: '21:00' },
    family: [{ name: 'ﾒｼﾞﾙｼ家族名', relation: '長女', phone: '000-0000-9001', address: 'ﾒｼﾞﾙｼ家族住所', kp: true, emergency: true }],
  }, KEEP, HIDE, extra || {});
}
const residents = [
  person('A01', '見本 目子'),
  /* 2人目: 本人の「印刷しない欄」がある方（意向は版に無い欄・医療情報は版と重なる欄） */
  person('A02', '見本 二子', { printHide: { secs: ['wishes', 'medical'] } }),
];
const ROSTER_KEYS = ['id', 'masterId', 'name', 'kana', 'room', 'gender', 'careLevel', 'active', 'updatedAt', 'birthDate', 'height', 'dischargeDate'];
function respond(body) {
  const a = body && body.action;
  if (a === 'getRoster') return { ok: true, roster: residents.map((r) => Object.fromEntries(ROSTER_KEYS.map((k) => [k, r[k]]))), stateRev: 1 };
  if (a === 'getResident') { const r = residents.find((x) => x.id === String(body.id)); return r ? { ok: true, record: JSON.parse(JSON.stringify(r)) } : { ok: false, error: 'not found' }; }
  if (a === 'getSection') { const r = residents.find((x) => x.id === String(body.id)); return r ? { ok: true, section: { id: r.id, name: r.name, room: r.room, allergy: r.allergy, mealForm: r.mealForm, preferredName: r.preferredName } } : { ok: false }; }
  if (a === 'getMedDict') return { ok: true, rows: [] };
  return { ok: true };
}
/* ── 渡した控えの偽物（メモリだけ） ── */
const store = { rows: {}, next: 100, calls: [], nofunc: false, failList: false, failPut: false, delay: {} };
function resetStore() {
  store.rows = { A01: [{ id: 11, to: 'family', on: '2026-12-18' }, { id: 10, to: 'staff', on: '2025-12-01' }], A02: [{ id: 12, to: 'cm', on: '2026-12-10' }] };
  store.calls = []; store.nofunc = false; store.failList = false; store.failPut = false; store.delay = {};
}
resetStore();
const TODAY = '2026-12-20';
function rpcAnswer(name, a) {
  if (store.nofunc) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
  if (name === 'fs_handout_list') {
    if (store.failList) return { status: 500, body: { code: 'XX000', message: 'x' } };
    const rows = (store.rows[a.p_resident_id] || []).filter((w) => !w.voided).map((w) => ({ id: w.id, to: w.to, on: w.on }));
    /* 形の崩れた行（捨てられること） */
    rows.push({ id: 'x', to: 'family', on: TODAY }, { id: 99, to: 'boss', on: TODAY }, { id: 98, to: 'cm', on: '2026-13-01' });
    return { body: { ok: true, ver: 1, today: TODAY, rows } };
  }
  if (name === 'fs_handout_put') {
    if (store.failPut) return { status: 500, body: { code: 'XX000', message: 'x' } };
    if (['staff', 'cm', 'family'].indexOf(a.p_to) < 0) return { body: { ok: false, error: 'badto' } };
    const list = store.rows[a.p_resident_id] = store.rows[a.p_resident_id] || [];
    const same = list.find((w) => !w.voided && w.to === a.p_to && w.on === TODAY);
    if (same) return { body: { ok: true, already: true, id: same.id, on: same.on } };
    const w = { id: ++store.next, to: a.p_to, on: TODAY }; list.unshift(w);
    return { body: { ok: true, written: true, id: w.id, on: w.on } };
  }
  if (name === 'fs_handout_void') {
    for (const k of Object.keys(store.rows)) { const w = store.rows[k].find((x) => x.id === a.p_id); if (w) { if (w.voided) return { body: { ok: true, already: true } }; w.voided = true; return { body: { ok: true, voided: true } }; } }
    return { body: { ok: false, error: 'notfound' } };
  }
  return { status: 404, body: { code: 'PGRST202', message: 'not served' } };
}

const SAMPLE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
async function open(opts) {
  const o = Object.assign({ role: 'office', login: true, width: 1280, height: 900, scale: 1, mobile: false, q: '' }, opts || {});
  const ctx = await browser.newContext({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.scale, isMobile: o.mobile, hasTouch: o.mobile, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求は空で答える */ }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(respond(body)) });
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  if (o.liveOff) {
    const bk = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'su-backend.json'), 'utf8'));
    bk.supabase = Object.assign({}, bk.supabase, { master_live: false, master_roster_read: false });
    await ctx.route('**/su-backend.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bk) }));
  }
  /* 渡した控えの関数だけをこの試験の偽物で答える（後に登録した方が先に効く） */
  await ctx.route(SB + '/rest/v1/rpc/fs_handout_*', async (route) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = route.request().url().split('/rpc/')[1].split('?')[0];
    let a = {};
    try { a = JSON.parse(route.request().postData() || '{}'); } catch (e) { a = {}; }
    store.calls.push({ name, a, role: o.role });
    const wait = store.delay[a.p_resident_id] || 0;
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const x = rpcAnswer(name, a);
    return route.fulfill({ status: x.status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(x.body) });
  });
  const st = Object.assign({}, fx.storage, { su_device_role: o.role });
  if (!o.login) delete st['sb-jhbernqawjrzqwrmqrih-auth-token'];
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e_init')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e_init', '1'); } }, st);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-12-20T10:00:00+09:00'));
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message)));
  await p.goto(srv.url + '/facesheet.html' + o.q, { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelectorAll('#rosterBox .rcard').length > 0, null, { timeout: 20000 });
  return { ctx, p, errs };
}
async function openRes(p, id, field) {
  await p.evaluate((id) => openResident(id), id);
  try {
    if (field) await p.waitForFunction(() => !!document.querySelector('#viewBox .fpanel[data-panel="safe"]'), null, { timeout: 15000 });
    else await p.waitForFunction((id) => window.curRec && String(curRec.id) === id && !!document.querySelector('#viewBox .fpanel[data-panel="all"]'), id, { timeout: 15000 });
  } catch (e) {
    const st = await p.evaluate(() => ({ role: localStorage.getItem('su_device_role'), view: document.getElementById('viewBox').textContent.slice(0, 120) }));
    throw new Error('詳細が開かない（' + id + '）: ' + JSON.stringify(st));
  }
}
/* 印刷の窓を開かずに、beforeprint → 集める → afterprint を起こす（ボタンの道をそのまま通る） */
async function stubPrint(p) {
  await p.evaluate(() => {
    window.__prints = [];
    window.print = function () {
      const vb = document.getElementById('viewBox'), hl = document.getElementById('hlBand');
      const pre = { vb: vb.outerHTML, hl: hl.outerHTML };
      window.dispatchEvent(new Event('beforeprint'));
      const st = document.getElementById('fsAudPage'), bk = document.getElementById('fsAudBlock');
      const during = { after: getComputedStyle(document.getElementById('sc-view'), '::after').content, block: bk ? bk.textContent : null, vbShown: getComputedStyle(vb).display !== 'none' || getComputedStyle(hl).display !== 'none', text: document.body.innerText, vb: vb.outerHTML, hl: hl.outerHTML, style: st ? st.textContent : null, all: document.body.classList.contains('fs-all-on'),
        emptySheet: Array.prototype.filter.call(vb.querySelectorAll('.sheet'), (s) => getComputedStyle(s).display !== 'none' && s.closest('.fpanel') && getComputedStyle(s.closest('.fpanel')).display !== 'none' && !s.innerText.trim()).length };
      window.dispatchEvent(new Event('afterprint'));
      window.__prints.push({ pre, during, post: { vb: vb.outerHTML, hl: hl.outerHTML, style: !!document.getElementById('fsAudPage'), block: !!document.getElementById('fsAudBlock') } });
    };
  });
}
async function printVia(p, kind, btn) {
  await p.evaluate((k) => { const s = document.getElementById('fsAud'); s.value = k; s.dispatchEvent(new Event('change')); }, kind);
  const n0 = await p.evaluate(() => (window.__prints || []).length);
  await p.emulateMedia({ media: 'print' });
  await p.evaluate((b) => document.getElementById(b).click(), btn);
  await p.waitForFunction((n) => window.__prints.length > n, n0, { timeout: 20000 });
  await p.emulateMedia({ media: 'screen' });
  return p.evaluate(() => window.__prints[window.__prints.length - 1]);
}
const has = (txt, w) => txt.indexOf(w) >= 0;
const allKeep = (txt) => Object.values(KEEP).concat(KEEP_EXTRA).filter((w) => !has(txt, w));
const allHide = (txt) => Object.values(HIDE).concat(HIDE_EXTRA).filter((w) => has(txt, w));

try {
  /* ── 1・2・8: 事務所PC・事務所のログイン ── */
  resetStore();
  const { ctx, p, errs } = await open({});
  await stubPrint(p);
  await openRes(p, 'A01');
  const marks = await p.evaluate(() => ['legacy', 'psych', 'adlMed', 'nightMed'].map((k) => [k,
    !!document.querySelector('#viewBox .fpanel[data-panel="all"] [data-fs-aud-part="' + k + '"]'),
    document.querySelectorAll('#viewBox .fpanel:not([data-panel="all"]) [data-fs-aud-part="' + k + '"]').length]));
  t('1a. 部品の印（移行前の記載・精神疾患の既往・服薬管理の行・夜間の睡眠薬）が「全体」とカテゴリのタブの両方に付いている', marks.every((m) => m[1] && m[2] >= 1), marks);
  t('1b. 家族情報の欄には印を足していない（ケアマネ用は伏せない・代表者の決定 2026-12-20）', await p.evaluate(() => !document.querySelector('#viewBox [data-fs-aud-part^="fam"],#viewBox [data-fs-aud-part="emgTel"]')));
  t('1c. 移行前の記載は画面には出ている（どの紙にも元から出ない）', await p.evaluate((w) => document.getElementById('viewBox').textContent.indexOf(w) >= 0, LEGACY));

  const res = {};
  for (const btn of ['printBtn', 'printAllBtn']) {
    for (const k of ['staff', 'cm', 'family']) res[btn + ':' + k] = await printVia(p, k, btn);
  }
  for (const btn of ['printBtn', 'printAllBtn']) {
    const nm = btn === 'printBtn' ? '「印刷」' : '「全体を印刷」';
    const s = res[btn + ':staff'].during, c = res[btn + ':cm'].during, f = res[btn + ':family'].during;
    t('1d. ' + nm + ' 社内用: 目印が全部ある（医療・服薬・既往も）', !allKeep(s.text).length && allHide(s.text).length === Object.values(HIDE).length + HIDE_EXTRA.length, { keepMissing: allKeep(s.text) });
    t('1e. ' + nm + ' ご家族用: 医療・服薬・既往の目印が0件（サマリ・安全上の注意の帯の再掲も）', !allHide(f.text).length, allHide(f.text));
    t('1f. ' + nm + ' ご家族用: 残す目印（氏名・食事・家族情報・意向など）は全部ある', !allKeep(f.text).length, allKeep(f.text));
    t('1g. ' + nm + ' ケアマネ用: 目印が社内用と同じに全部見える（家族の住所・電話・緊急連絡先も）', c.text === s.text, { cmMissing: allKeep(c.text).concat(Object.values(HIDE).filter((w) => !has(c.text, w))) });
    t('1h. ' + nm + ' ケアマネ用: 刷っている間も #viewBox・#hlBand は社内用と同じ', c.vb === s.vb && c.hl === s.hl);
    t('1i. ' + nm + ' 移行前の記載はどの版の紙にも出ない（今までどおり）', ![s, c, f].some((x) => has(x.text, LEGACY)));
    t('2a. ' + nm + ' 刷った後の DOM は刷る前と同じ（3種とも）', ['staff', 'cm', 'family'].every((k) => res[btn + ':' + k].pre.vb === res[btn + ':' + k].post.vb && res[btn + ':' + k].pre.hl === res[btn + ':' + k].post.hl));
    t('8a. ' + nm + ' 余白の印: ケアマネ用・ご家族用の印刷の間だけ左上の箱にあり、社内用では無く、後で外れる',
      s.style === null && /@top-left\{content:"ケアマネ用"/.test(c.style || '') && /@top-left\{content:"ご家族用"/.test(f.style || '') &&
      ['staff', 'cm', 'family'].every((k) => !res[btn + ':' + k].post.style), { s: s.style, c: c.style, f: f.style });
  }
  t('1o. 「全体を印刷」は全体1枚の形（body.fs-all-on）で刷り、「印刷」はその形でない', ['staff', 'cm', 'family'].every((k) => res['printAllBtn:' + k].during.all === true && res['printBtn:' + k].during.all === false));
  t('1j. ご家族用の「印刷」では、欄が全部外れた紙（医療・服薬）の枠が残らない', res['printBtn:family'].during.emptySheet === 0, res['printBtn:family'].during.emptySheet);
  t('1k. ご家族用でも「服薬管理」以外の ADL の表の行（移動など）は残る', has(res['printBtn:family'].during.text, '行動・心理症状'));
  /* 2b: ご家族用で刷った後に社内用で刷ると、最初から社内用で刷った時と同じ */
  const again = await printVia(p, 'staff', 'printBtn');
  t('2b. ご家族用で刷った後の社内用の紙は、最初から社内用で刷った紙と同じ', again.during.vb === res['printBtn:staff'].during.vb && again.during.hl === res['printBtn:staff'].during.hl && again.during.text === res['printBtn:staff'].during.text);
  const toastTxt = await p.evaluate(() => document.getElementById('toast').textContent);
  await printVia(p, 'family', 'printBtn');
  await p.waitForFunction(() => /渡した控え/.test(document.getElementById('toast').textContent), null, { timeout: 12000 }).catch(() => {});
  t('1l. ボタンからご家族用で刷った後に「渡したら「渡した控え」に記録してください」と出る', /渡したら「渡した控え」に記録してください/.test(await p.evaluate(() => document.getElementById('toast').textContent)), toastTxt);

  /* 4: 伏せている間に薬効辞書が届いても、薬の目印が見えない */
  await p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'family'; s.dispatchEvent(new Event('change')); });
  await p.emulateMedia({ media: 'print' });
  const md = await p.evaluate(() => {
    window.dispatchEvent(new Event('beforeprint'));
    fsMdMap = Object.create(null); fsMdPatch_();
    const txt = document.body.innerText;
    window.dispatchEvent(new Event('afterprint'));
    return { hit: txt.indexOf('ﾒｼﾞﾙｼ定期薬') >= 0, patched: !!document.querySelector('#viewBox .meds-reg') };
  });
  await p.emulateMedia({ media: 'screen' });
  t('4. 伏せている間に薬効辞書が届いて薬の欄が差し替わっても、薬の目印は紙に見えない', !md.hit && md.patched, md);

  /* 1m: 本物の PDF（Chrome が beforeprint を起こす道）でも、ご家族用で医療の目印が出ない */
  const pdfDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsaud-'));
  try {
    let tool = true;
    try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); } catch (e) { tool = false; }
    if (!tool) {
      /* CI では空振りにしない（flow-check.yml が poppler-utils を入れる）。手元だけ未実施として通す */
      if (process.env.CI) t('1m. 本物の PDF の文字を読む道具（pdftotext）がある（CI）', false, 'pdftotext が見つからない');
      else console.log('  － 1m. pdftotext が無いので本物の PDF の文字は見ていない（未実施）');
    } else {
      const norm = (w) => w.replace(/\s+/g, '');
      for (const all of [false, true]) {
        const nm = all ? '「全体を印刷」' : '「印刷」';
        const got = {};
        for (const k of ['staff', 'cm', 'family']) {
          await p.evaluate((kk) => { const s = document.getElementById('fsAud'); s.value = kk; s.dispatchEvent(new Event('change')); }, k);
          if (all) await p.evaluate(() => document.body.classList.add('fs-all-on'));
          const f1 = path.join(pdfDir, k + (all ? '-all' : '') + '.pdf');
          await p.emulateMedia({ media: null });   /* PDF は印刷の見た目で作る（Chrome が beforeprint を起こす） */
          await p.pdf({ path: f1, preferCSSPageSize: true, printBackground: true });
          await p.emulateMedia({ media: 'screen' });
          if (all) await p.evaluate(() => document.body.classList.remove('fs-all-on'));
          got[k] = norm(execFileSync('pdftotext', ['-layout', f1, '-'], { encoding: 'utf8' }));
        }
        const words = Object.values(HIDE).concat(HIDE_EXTRA).map(norm);
        const ctl = words.filter((w) => got.staff.indexOf(w) < 0);
        const ctlCm = words.filter((w) => got.cm.indexOf(w) < 0);
        const leak = words.filter((w) => got.family.indexOf(w) >= 0);
        const keep = ['ﾒｼﾞﾙｼ家族名', 'ﾒｼﾞﾙｼ食形態', '良眠', '認知症自立度', 'ﾒｼﾞﾙｼ行動補足', 'ﾒｼﾞﾙｼACP'].filter((w) => got.family.indexOf(w) < 0);
        t('1m. 本物の PDF ' + nm + ': 社内用には伏せる目印が全部ある（読めていることの対照）', !ctl.length, ctl);
        t('1m. 本物の PDF ' + nm + ': ケアマネ用にも伏せる目印が全部ある', !ctlCm.length, ctlCm);
        t('1m. 本物の PDF ' + nm + ': ご家族用は伏せる目印（HIDE と HIDE_EXTRA）が0件で、残す目印はある', !leak.length && !keep.length, { leak, keep });
      }
      t('1n. PDF を作った後、DOM に版の印・余白の印が残っていない', await p.evaluate(() => !document.getElementById('fsAudPage') && !document.getElementById('fsAudBlock') && !document.querySelector('#viewBox .fs-aud-lastvis')));
      await p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'staff'; s.dispatchEvent(new Event('change')); });
    }
  } finally { fs.rmSync(pdfDir, { recursive: true, force: true }); }

  /* 5: 別の方・一覧・読み込み直しで社内用へ戻る。端末に残らない */
  await p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'family'; s.dispatchEvent(new Event('change')); });
  t('5a. ご家族用を選ぶと画面に一言が出る', /ご家族用の紙には、既往歴・サービス／医療情報／薬剤情報／過去の臨時薬／医療支援経過／移行前の記載／精神疾患の既往／服薬管理（ADL の表）／夜間の状態の睡眠薬／夜間の状態の補足／褥瘡／認知症の種類・HDS-R\/MMSE／DNAR／入院中の札と、サマリ・安全上の注意の帯の同じ内容を出しません。/.test(await p.evaluate(() => document.getElementById('fsAudNote').textContent)));
  await p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'cm'; s.dispatchEvent(new Event('change')); });
  t('5b. ケアマネ用の一言は「社内用と同じ内容」', (await p.evaluate(() => document.getElementById('fsAudNote').textContent)) === 'ケアマネ用の紙は、社内用と同じ内容です（紙の余白に「ケアマネ用」と出ます）。');
  await openRes(p, 'A02');
  t('5c. 別の方を開くと社内用へ戻り、一言は消える', await p.evaluate(() => document.getElementById('fsAud').value === 'staff' && document.getElementById('fsAudNote').hidden));
  await p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'family'; s.dispatchEvent(new Event('change')); });
  await p.click('#backBtn');
  t('5d. 一覧へ戻ると社内用へ戻る', await p.evaluate(() => document.getElementById('fsAud').value === 'staff'));
  const store1 = await p.evaluate(async () => {
    const dump = (s) => { const o = {}; for (let i = 0; i < s.length; i++) o[s.key(i)] = s.getItem(s.key(i)); return o; };
    let dbs = [];
    try { dbs = (await indexedDB.databases()).map((d) => d.name); } catch (e) { dbs = ['?']; }
    return { ls: dump(localStorage), ss: dump(sessionStorage), dbs };
  });
  const flat = JSON.stringify([store1.ls, store1.ss]);
  t('5e. localStorage・sessionStorage に種類・控え（番号・日付）が残らない', !/fsAud|fs_handout|handout|"family"|"cm"|ご家族用|ケアマネ用|2026-12-18/.test(flat) && !Object.keys(store1.ls).concat(Object.keys(store1.ss)).some((k) => /aud|handout/i.test(k)), Object.keys(store1.ls).concat(Object.keys(store1.ss)));
  /* 動作の速さの記録（su-perf.js の su_perf・前からある）のほかに IndexedDB を作らない */
  t('5f. IndexedDB に種類・控えの入れ物を作らない（前からある動作の記録 su_perf だけ）', store1.dbs.filter((n) => n !== 'su_perf').length === 0, store1.dbs);
  await openRes(p, 'A01');
  await p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'family'; s.dispatchEvent(new Event('change')); });
  await p.reload({ waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelectorAll('#rosterBox .rcard').length > 0, null, { timeout: 20000 });
  const r0 = await p.evaluate(() => document.getElementById('fsAud').value);
  await openRes(p, 'A01');
  t('5g. 読み込み直すと社内用から始まる（ブラウザが前の選びを戻さない）', r0 === 'staff' && await p.evaluate(() => document.getElementById('fsAud').value === 'staff' && document.getElementById('fsAudNote').hidden), r0);
  t('1z. 画面のエラーなし', !errs.length, errs);
  await ctx.close();

  /* ── 9: 伏せを付けられなかった時は中身を刷らない（fail-closed） ── */
  {
    const o = await open({});
    await stubPrint(o.p);
    await openRes(o.p, 'A01');
    /* 部品の印を付けた後（控えを取った後）で例外を出す */
    await o.p.evaluate(() => { window.__origAPH = applyPrintHide; applyPrintHide = function () { throw new Error('試験のための失敗'); }; });
    for (const btn of ['printBtn', 'printAllBtn']) {
      const f = await printVia(o.p, 'family', btn);
      const lines = f.during.text.split('\n').map((x) => x.trim()).filter(Boolean);
      const leak = Object.values(KEEP).concat(Object.values(HIDE), HIDE_EXTRA, KEEP_EXTRA).filter((w) => f.during.text.indexOf(w) >= 0);
      t('9a. ' + btn + ': 伏せを付けられない時、紙に入居者の目印が0件', !leak.length, leak);
      t('9b. ' + btn + ': 紙には断りの1行だけ（印刷の見た目で #sc-view の後ろに出る文）', f.during.after === '"ご家族用の紙を準備できませんでした。読み込み直して、もう一度印刷してください。"', f.during.after);
      t('9c. ' + btn + ': 印刷の間は断りの style があり、#viewBox・#hlBand は見えない', /#hlBand,#viewBox\{display:none !important\}/.test(f.during.block || '') && !f.during.vbShown, { block: f.during.block, shown: f.during.vbShown, lines: lines.slice(0, 6) });
      { const dv = (a, b) => { let k = 0; while (k < a.length && a[k] === b[k]) k++; return a.slice(Math.max(0, k - 80), k + 120) + ' ／ ' + b.slice(Math.max(0, k - 80), k + 120); };
        t('9d. ' + btn + ': 刷った後の DOM は刷る前と同じ・断りの style も余白の印も残らない', f.post.vb === f.pre.vb && f.post.hl === f.pre.hl && !f.post.style && !f.post.block, f.post.vb === f.pre.vb ? { hl: f.post.hl === f.pre.hl, style: f.post.style, block: f.post.block } : dv(f.pre.vb, f.post.vb)); }
      await o.p.waitForFunction(() => /ご家族用の紙を準備できませんでした/.test(document.getElementById('toast').textContent), null, { timeout: 12000 }).catch(() => {});
      const tt = await o.p.evaluate(() => document.getElementById('toast').textContent);
      t('9e. ' + btn + ': 刷った後に同じ断りを知らせ、「渡したら」は出さない', /ご家族用の紙を準備できませんでした/.test(tt) && !/渡したら/.test(tt), tt);
    }
    await o.p.evaluate(() => { applyPrintHide = window.__origAPH; });
    /* 必ず描かれる部品の印が外れた時（描き方が変わった等）も断りの紙になる */
    for (const part of ['nightMed', 'adlMed', 'psych', 'bedsore', 'dementia', 'dnar']) {
      for (const btn of ['printBtn', 'printAllBtn']) {
        await openRes(o.p, 'A02');
        await openRes(o.p, 'A01');
        await o.p.evaluate((pp) => document.querySelectorAll('#viewBox [data-fs-aud-part="' + pp + '"]').forEach((el) => el.removeAttribute('data-fs-aud-part')), part);
        const f = await printVia(o.p, 'family', btn);
        const leak = ['ﾒｼﾞﾙｼ睡眠薬', '睡眠薬使用有', '服薬管理', 'ﾒｼﾞﾙｼ精神既往', 'ﾒｼﾞﾙｼ生活歴', 'ﾒｼﾞﾙｼ褥瘡', 'ﾒｼﾞﾙｼ認知種類', 'ﾒｼﾞﾙｼDNAR', '入院中'].filter((w) => f.during.text.indexOf(w) >= 0);
        t('9h. 印（' + part + '）が外れていると ' + btn + ' は断りの紙になり、睡眠薬・服薬管理などの文字が紙に出ない', !!f.during.block && !f.during.vbShown && !leak.length && f.post.vb === f.pre.vb, { block: !!f.during.block, leak });
      }
    }
    /* 夜間の行で、□だけが包まれ薬剤名が印の外に出ている時も止める */
    for (const btn of ['printBtn', 'printAllBtn']) {
      await openRes(o.p, 'A02');
      await openRes(o.p, 'A01');
      const moved = await o.p.evaluate(() => { let n = 0; document.querySelectorAll('#viewBox [data-fs-aud-part="nightMed"]').forEach((w) => { const d = w.lastElementChild; if (d && /ﾒｼﾞﾙｼ睡眠薬/.test(d.textContent)) { w.parentNode.insertBefore(d, w.nextSibling); n++; } }); return n; });
      const f = await printVia(o.p, 'family', btn);
      t('9i. 薬剤名だけが印の外に出ていると ' + btn + ' は断りの紙になる', moved > 0 && !!f.during.block && f.during.text.indexOf('ﾒｼﾞﾙｼ睡眠薬') < 0, { moved, block: !!f.during.block });
    }
    /* 書いた方・入院中の方だけに描かれる部品（夜間の補足・入院中の札）は、印が外れて文字が印の外に残ると止める */
    for (const sc of [
      { nm: '夜間の補足の印が外れた', fn: () => document.querySelectorAll('#viewBox [data-fs-aud-part="nightNote"]').forEach((el) => el.removeAttribute('data-fs-aud-part')), w: 'ﾒｼﾞﾙｼ夜間補足' },
      { nm: '入院中の札の印が外れた', fn: () => document.querySelectorAll('#hlBand [data-fs-aud-part="hosp"]').forEach((el) => el.removeAttribute('data-fs-aud-part')), w: '入院中' },
    ]) {
      for (const btn of ['printBtn', 'printAllBtn']) {
        await openRes(o.p, 'A02');
        await openRes(o.p, 'A01');
        await o.p.evaluate(sc.fn);
        const f = await printVia(o.p, 'family', btn);
        t('9k. ' + sc.nm + '時、' + btn + ' は断りの紙になり、その文字が紙に出ない', !!f.during.block && f.during.text.indexOf(sc.w) < 0 && f.post.hl === f.pre.hl && f.post.vb === f.pre.vb, { block: !!f.during.block });
      }
    }
    await openRes(o.p, 'A02');
    await openRes(o.p, 'A01');
    /* ケアマネ用は伏せる物が無いので今のまま（余白の印だけ・断りは出ない） */
    const c = await printVia(o.p, 'cm', 'printBtn');
    t('9f. 同じ失敗でもケアマネ用は今のまま刷れる（断りの style は付かない）', !c.during.block && /@top-left\{content:"ケアマネ用"/.test(c.during.style || '') && c.during.text.indexOf('ﾒｼﾞﾙｼ生活歴') >= 0);
    await o.p.evaluate(() => { applyPrintHide = window.__origAPH; });
    const ok = await printVia(o.p, 'family', 'printBtn');
    t('9g. 元に戻せば、次のご家族用の印刷は普通に伏せて刷れる', !ok.during.block && ok.during.text.indexOf('ﾒｼﾞﾙｼ生活歴') >= 0 && ok.during.text.indexOf('ﾒｼﾞﾙｼ定期薬') < 0);
    await o.ctx.close();
  }

  /* ── 3: 本人の「印刷しない欄」がある方 ── */
  {
    const o = await open({});
    await stubPrint(o.p);
    await openRes(o.p, 'A02');
    const before = await o.p.evaluate(() => ({ tags: document.querySelectorAll('#viewBox .nop-tag').length, nop: document.querySelectorAll('#viewBox [data-nop]').length }));
    const f = await printVia(o.p, 'family', 'printAllBtn');
    const after = await o.p.evaluate(() => ({ tags: document.querySelectorAll('#viewBox .nop-tag').length, nop: document.querySelectorAll('#viewBox [data-nop]').length }));
    t('3a. 本人の印（.nop-tag・data-nop）は刷った後も同じ数だけ残り、版の分だけ消える', before.tags > 0 && before.nop > 0 && after.tags === before.tags && after.nop === before.nop && f.pre.vb === f.post.vb, { before, after });
    t('3b. 刷っている間は本人の欄（意向）も版の欄（既往・薬）も見えない', !has(f.during.text, 'ﾒｼﾞﾙｼ本人意向') && !has(f.during.text, 'ﾒｼﾞﾙｼ定期薬') && !has(f.during.text, 'ﾒｼﾞﾙｼ既往名') && has(f.during.text, 'ﾒｼﾞﾙｼ生活歴'));
    const s = await printVia(o.p, 'staff', 'printAllBtn');
    t('3c. 同じ方を社内用で刷ると本人の指定だけが効く（意向は見えず、既往は見える）', !has(s.during.text, 'ﾒｼﾞﾙｼ本人意向') && has(s.during.text, 'ﾒｼﾞﾙｼ既往名'));
    await o.ctx.close();
  }

  /* ── 6: 渡した控え ── */
  {
    resetStore();
    const o = await open({});
    await openRes(o.p, 'A01');
    await o.p.waitForFunction(() => !document.getElementById('fsHo').hidden && /12\/18/.test(document.getElementById('fsHoList').textContent), null, { timeout: 15000 });
    const lt = await o.p.evaluate(() => document.getElementById('fsHoList').textContent);
    t('6a. 開くと list を1回だけ読み、控えが出る（今年は月/日・去年は年つき・崩れた行は捨てる）',
      store.calls.filter((c) => c.name === 'fs_handout_list').length === 1 && /12\/18 ご家族用/.test(lt) && /2025\/12\/1 社内用/.test(lt) && (lt.match(/取り消す/g) || []).length === 2, { lt, calls: store.calls });
    await o.p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'family'; s.dispatchEvent(new Event('change')); });
    t('6b. 記録のボタンは今選んでいる種類で出る', (await o.p.textContent('#fsHoPut')) === '「ご家族用」を今日渡したと記録');
    await o.p.click('#fsHoPut');
    await o.p.waitForFunction(() => /記録しました/.test(document.getElementById('fsHoMsg').textContent), null, { timeout: 10000 }).catch(() => {});
    const put1 = store.calls.filter((c) => c.name === 'fs_handout_put').slice(-1)[0];
    t('6c. put は番号と種類だけを送り（日付は送らない）、「記録しました」で一覧の先頭に出る',
      put1 && JSON.stringify(put1.a) === JSON.stringify({ p_resident_id: 'A01', p_to: 'family' }) && /^12\/20 ご家族用/.test(await o.p.textContent('#fsHoList')), put1);
    await o.p.click('#fsHoPut');
    await o.p.waitForFunction(() => /記録済み/.test(document.getElementById('fsHoMsg').textContent), null, { timeout: 10000 }).catch(() => {});
    t('6d. 同じ日・同じ種類は「今日の分は記録済みです」', (await o.p.textContent('#fsHoMsg')) === '今日の分は記録済みです');
    /* 取り消しは確かめの窓の後だけ */
    await o.p.evaluate(() => { window.__asked = []; window.SUDialog.confirm = (m) => { window.__asked.push(m); return Promise.resolve(window.__answer === true); }; window.__answer = false; });
    await o.p.click('#fsHoList .fs-ho-void');
    await o.p.waitForTimeout(300);
    t('6e. 取り消しは確かめの窓を出し、キャンセルでは送らない', (await o.p.evaluate(() => window.__asked.length)) === 1 && !store.calls.some((c) => c.name === 'fs_handout_void'));
    await o.p.evaluate(() => { window.__answer = true; });
    await o.p.click('#fsHoList .fs-ho-void');
    await o.p.waitForFunction(() => /取り消しました/.test(document.getElementById('fsHoMsg').textContent), null, { timeout: 10000 }).catch(() => {});
    const v1 = store.calls.filter((c) => c.name === 'fs_handout_void').slice(-1)[0];
    t('6f. OK の後に番号だけで取り消し、一覧から消える', v1 && v1.a.p_id === 101 && !/12\/20 ご家族用/.test(await o.p.textContent('#fsHoList')), v1);
    store.failPut = true;
    await o.p.click('#fsHoPut');
    await o.p.waitForFunction(() => /記録できませんでした/.test(document.getElementById('fsHoMsg').textContent), null, { timeout: 10000 }).catch(() => {});
    const pm = await o.p.textContent('#fsHoMsg');
    t('6g. 記録に失敗した時は「記録しました」と出さず、職員に分かる言葉で断る', /記録できませんでした/.test(pm) && !/記録しました|XX000|500/.test(pm), pm);
    store.failPut = false;
    await o.p.emulateMedia({ media: 'print' });
    const pr = await o.p.evaluate(() => ['fsHo', 'fsAudNote', 'fsAudWrap'].map((id) => document.getElementById(id).getClientRects().length));
    await o.p.emulateMedia({ media: 'screen' });
    t('6h. 控えの行・一言・渡す相手の選びは紙に出ない', pr.every((d) => d === 0), pr);
    /* 遅れて届いた前の方の答えを出さない */
    store.calls = []; store.delay = { A01: 1500 };
    await o.p.click('#backBtn');
    await o.p.evaluate(() => openResident('A01'));
    await o.p.evaluate(() => openResident('A02'));
    await o.p.waitForFunction(() => /12\/10 ケアマネ用/.test(document.getElementById('fsHoList').textContent), null, { timeout: 10000 }).catch(() => {});
    await o.p.waitForTimeout(2000);
    const lt2 = await o.p.textContent('#fsHoList');
    t('6i. 遅れて届いた前の方の控えを、次に開いた方の行に出さない', /12\/10 ケアマネ用/.test(lt2) && !/12\/18|ご家族用/.test(lt2), lt2);
    store.delay = {};
    store.failList = true;
    await o.p.evaluate(() => openResident('A01'));
    await o.p.waitForFunction(() => /控えを読めませんでした/.test(document.getElementById('fsHoList').textContent), null, { timeout: 10000 }).catch(() => {});
    t('6j. 読めない時は「控えを読めませんでした」と出し、記録のボタンを出さない', /控えを読めませんでした/.test(await o.p.textContent('#fsHoList')) && await o.p.evaluate(() => document.getElementById('fsHoPut').hidden));
    store.failList = false; store.nofunc = true;
    await o.p.evaluate(() => openResident('A02'));
    await o.p.waitForTimeout(1500);
    t('6k. 関数がまだ無い時は「渡した控え」の行を出さない', await o.p.evaluate(() => document.getElementById('fsHo').hidden));
    store.nofunc = false;
    await o.ctx.close();

    /* 現場の端末・ログインしていない端末では rpc を1本も呼ばない */
    store.calls = [];
    const f = await open({ role: 'field' });
    await openRes(f.p, 'A01', true);
    await f.p.waitForTimeout(1500);
    t('6l. 現場の端末では控えの rpc を1本も呼ばず、渡す相手の選びも控えも出ない', !store.calls.length && await f.p.evaluate(() => document.getElementById('fsAudWrap').hidden && document.getElementById('fsHo').hidden), store.calls);
    await f.ctx.close();
    /* 入居者マスタを切り替える前の形（master_live が切）にして、ログインしていない端末でも合言葉で詳細を開ける場面を作る */
    const n = await open({ login: false, liveOff: true });
    await openRes(n.p, 'A01');
    await n.p.waitForTimeout(1500);
    t('6m. ログインしていない端末では控えの rpc を1本も呼ばず、控えの行も出ない', !store.calls.length && await n.p.evaluate(() => document.getElementById('fsHo').hidden), store.calls);
    await n.ctx.close();
  }

  /* ── 6n: 控えの箱が出ていない時（関数が無い・ログインしていない）は「渡したら」の一言を出さない ── */
  for (const sc of [{ nm: '関数が無い', opt: {}, nofunc: true }, { nm: 'ログインしていない', opt: { login: false, liveOff: true }, nofunc: false }]) {
    resetStore(); store.nofunc = sc.nofunc;
    const o = await open(sc.opt);
    await stubPrint(o.p);
    await openRes(o.p, 'A01');
    await o.p.waitForTimeout(1200);
    const hoHidden = await o.p.evaluate(() => document.getElementById('fsHo').hidden);
    const f = await printVia(o.p, 'family', 'printBtn');
    await o.p.waitForTimeout(1500);
    const tt = await o.p.evaluate(() => document.getElementById('toast').textContent);
    t('6n. ' + sc.nm + '時: 控えの箱は出ず、ご家族用で刷っても「渡したら」の一言を出さない（紙は普通に伏せて刷れる）',
      hoHidden && !/渡したら/.test(tt) && !f.during.block && f.during.text.indexOf('ﾒｼﾞﾙｼ定期薬') < 0 && f.during.text.indexOf('ﾒｼﾞﾙｼ生活歴') >= 0, { hoHidden, tt });
    await o.ctx.close();
  }
  store.nofunc = false;

  /* ── 9j: 記録がほとんど空の方でも、必ず描かれる部品の印は付き、ご家族用は断りの紙にならない ── */
  {
    residents.push({ id: 'A03', masterId: 'A03', name: '見本 三子', kana: 'ミホン ミコ', room: '105', active: true, updatedAt: '2026-01-01T09:00:00+09:00' });
    resetStore();
    const o = await open({});
    await stubPrint(o.p);
    await openRes(o.p, 'A03');
    for (const btn of ['printBtn', 'printAllBtn']) {
      const f = await printVia(o.p, 'family', btn);
      t('9j. 記録がほとんど空の方を ' + btn + ' でご家族用に刷ると、断りの紙にならず普通に刷れる', !f.during.block && f.during.vbShown && f.during.text.indexOf('見本') >= 0 && f.post.vb === f.pre.vb, { block: !!f.during.block });
    }
    await o.ctx.close();
    residents.pop();
  }

  /* ── 7: iPhone の幅 ── */
  {
    const VIEWS = [{ key: '375', width: 375, height: 812, scale: 2 }, { key: '200%', width: 195, height: 422, scale: 4 }];
    const measure = () => {
      const W = document.documentElement.clientWidth;
      const vis = (el) => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && el.offsetParent !== null || cs.position === 'fixed'; };
      const out = { page: document.documentElement.scrollWidth - W, wide: [], small: [], nTable: 0, nTap: 0 };
      document.querySelectorAll('#sc-view table, #sc-view .row-cells, #sc-view .sheet').forEach((el) => {
        if (!vis(el)) return;
        out.nTable++;
        const r = el.getBoundingClientRect();
        /* 表（border-collapse）は外枠の線の半分が scrollWidth に入り、中身が収まっていても数 px 大きく出るので、
           表だけは「どれかのセルの中身がセルの幅を超えているか（セルの scrollWidth）」で見る。行末の全角の空白が
           はみ出して見える箱の端（目に見えない）は数えない。枠・箱は今までどおり scrollWidth */
        const spill = el.tagName === 'TABLE'
          ? Array.prototype.some.call(el.querySelectorAll('th,td'), (c) => c.scrollWidth > c.clientWidth + 1)
          : el.scrollWidth > el.clientWidth + 1;
        if (r.right > W + 0.5 || spill) {
          /* はみ出している中身のいちばん右の物（直す所を探す手がかり） */
          let worst = null;
          el.querySelectorAll('*').forEach((d) => { const q = d.getBoundingClientRect(); if (q.right > r.right - 1 && (!worst || q.right > worst.r)) worst = { r: q.right, s: d.tagName + '.' + (d.className || '') + '「' + (d.textContent || '').trim().slice(0, 8) + '」' }; });
          out.wide.push(el.tagName + '.' + (el.className || '') + ' ' + Math.round(r.right) + '/' + W + ' sw' + el.scrollWidth + '>' + el.clientWidth + (worst ? ' ← ' + worst.s : ''));
        }
      });
      document.querySelectorAll('button, a[href], select, .ftab, .bnav button').forEach((el) => {
        if (!vis(el) || el.closest('.modal:not(.on)')) return;
        out.nTap++;
        const r = el.getBoundingClientRect();
        if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.small.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' 「' + (el.textContent || '').trim().slice(0, 12) + '」');
      });
      return out;
    };
    for (const v of VIEWS) {
      for (const role of ['office', 'field']) {
        resetStore();
        const o = await open({ role, width: v.width, height: v.height, scale: v.scale, mobile: true });
        await openRes(o.p, 'A01', role === 'field');
        await o.p.waitForTimeout(800);
        const tabs = role === 'field' ? [null] : await o.p.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#ftabs .ftab'), (b) => b.getAttribute('data-tab')));
        const agg = { page: 0, wide: new Set(), small: new Set(), nTable: 0, nTap: 0 };
        for (const tb of tabs) {
          if (tb) { await o.p.evaluate((k) => document.querySelector('#ftabs .ftab[data-tab="' + k + '"]').click(), tb); await o.p.waitForTimeout(150); }
          const m = await o.p.evaluate(measure);
          agg.page = Math.max(agg.page, m.page); agg.nTable += m.nTable; agg.nTap += m.nTap;
          m.wide.forEach((x) => agg.wide.add((tb || 'safe') + ': ' + x));
          m.small.forEach((x) => agg.small.add(x));
        }
        const nm = '幅' + v.key + '・' + (role === 'office' ? '事務所' : '現場') + '・' + tabs.length + 'タブ';
        console.log('    測定 ' + nm + ': 横はみ出し ' + agg.page + 'px／幅を超える表 ' + agg.wide.size + '（調べた表・枠 ' + agg.nTable + '）／44px 未満の押す所 ' + agg.small.size + '（調べた押す所 ' + agg.nTap + '）');
        t('7d. ' + nm + ': 調べた物が0件ではない（表・枠と押す所を数えている）', agg.nTable > 0 && agg.nTap > 0, { nTable: agg.nTable, nTap: agg.nTap });
        t('7a. ' + nm + ': ページが横に送られない', agg.page <= 0, agg.page);
        t('7b. ' + nm + ': 詳細の表（table・.row-cells・.sheet）が画面の幅を超えない', !agg.wide.size, [...agg.wide].slice(0, 8));
        t('7c. ' + nm + ': 見えている押す所が 44×44px 以上', !agg.small.size, [...agg.small].slice(0, 12));
        if (shots) { fs.mkdirSync(shots, { recursive: true }); await o.p.screenshot({ path: path.join(shots, 'facesheet_aud_' + v.key.replace('%', 'pct') + '_' + role + '.png'), fullPage: true }); }
        await o.ctx.close();
      }
    }
  }
} catch (e) {
  fail++; console.log('  ✗ 例外: ' + (e && e.stack || e));
} finally {
  await browser.close();
  await srv.close();
}
console.log(`\n合格 ${pass} ／ 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
