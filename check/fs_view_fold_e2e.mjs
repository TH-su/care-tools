/* check/fs_view_fold_e2e.mjs — フェイスシートのスマホで、タブの段を「表示：〇〇」のボタン1つに畳む形（代表者の決定 2026-12-28）を、本物の画面と架空データで通す。
 *
 *   node check/fs_view_fold_e2e.mjs [--shots <置き場所>]
 *
 * 通信は全部横取りし、外へは出ない。入居者はここで作る架空の14名（入院中1名・退去2名・長い氏名1名を含む）。
 * 確かめること:
 *   A. 開け閉め: 押す・選ぶ・別の所を押す・Esc・Tab で外へ出る・矢印の鍵。aria-expanded・焦点の戻り先
 *   B. ボタンの字が、選んだ表示・検索・退去／すべて・読み込み直しの後も、今の表示と合う
 *   C. 幅が変わった時（端末を横にする・640px の境目）と「？」
 *   D. 現場の端末: 誕生日・食形態一覧を畳んだ中にも出さない・鍵でも行かない
 *   H. 開いたまま外を押した1回は閉じるだけ（指とマウス）。送った後の1回目の押しは普通に効く
 *   I. 個票から戻った時・裏で一覧が描き直された時・番号つきで個票から開いた時の「？」
 *   J. 初めての案内の帯・ログインしていない端末の帯が出ている時も重ならない
 *   F. 幅・字200%・暗い設定で、はみ出し・字の切れ・重なり・44px 未満が無い
 *   G. 641px 以上は今までどおり
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/facesheet.mjs';

const { chromium } = loadPlaywright();
const si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? process.argv[si + 1] : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const NAMES = [['架空 一郎', 'カクウ イチロウ'], ['見本 花子', 'ミホン ハナコ'], ['試験 二郎', 'シケン ジロウ'], ['仮名 春子', 'カメイ ハルコ'], ['例示 三郎', 'レイジ サブロウ'], ['模擬 秋子', 'モギ アキコ'], ['架空見本試験 長名太郎左衛門', 'カクウミホンシケン ナガナタロウザエモン'],
  ['架空 二郎', 'カクウ ジロウ'], ['見本 春子', 'ミホン ハルコ'], ['試験 四郎', 'シケン シロウ'], ['仮名 秋子', 'カメイ アキコ'], ['例示 花子', 'レイジ ハナコ'], ['模擬 一郎', 'モギ イチロウ'], ['架空 春子', 'カクウ ハルコ']];
const pad = (n) => String(n).padStart(2, '0');
const people = NAMES.map(([name, kana], i) => ({ id: 'R' + pad(i + 1), masterId: 'R' + pad(i + 1), name, kana, room: String(i < 7 ? 101 + i : 194 + i), gender: i % 2 ? '女' : '男', careLevel: '要介護' + (1 + i % 5), active: i < 12, hospitalized: i === 3,
  updatedAt: '2026-01-01T09:00:00+09:00', birthDate: '19' + (28 + i) + '-' + pad(1 + i % 12) + '-' + pad(10 + i), height: String(150 + i), dischargeDate: i < 12 ? '' : '2025-12-01', family: [], rhythm: {} }));
const respond = (b) => {
  if (b.action === 'getRoster' || b.action === 'getRosterSafe') return { ok: true, roster: people, stateRev: 1 };
  if (b.action === 'getBulk' || b.action === 'getListFull' || b.action === 'getMealList') return { ok: true, rows: people };
  if (b.action === 'getResident' || b.action === 'getSection') return { ok: true, record: people.find((r) => r.id === String(b.id)) };
  return b.action === 'stateRev' ? { ok: true, rev: 1 } : { ok: true };
};
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

async function open(w, h, o = {}) {
  const phone = w <= 640 && !o.mouse;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, colorScheme: o.dark ? 'dark' : 'light', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || /^(data|blob):/.test(u)) return route.continue();
    if (u.startsWith('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/')) {
      let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(respond(b)) });
    }
    if (u.includes('.supabase.co/')) return fx.routes[0].handle(route);
    return route.abort();
  });
  const st0 = { ...fx.storage, su_device_role: o.role || 'office' };
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e', '1'); } }, st0);
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 200)));
  p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.clock.setFixedTime(new Date('2026-01-14T10:00:00+09:00'));
  await p.goto(srv.url + '/facesheet.html' + (o.q || ''));
  await ready(p, o.band);
  return { ctx, p, errs };
}
async function ready(p, band) {
  await p.waitForFunction(() => document.querySelector('#rosterBox .rrow,#rosterBox .rcard,#rosterBox table'), null, { timeout: 20000 });
  await p.waitForTimeout(400);
  if (!band) await p.evaluate(() => { const b = document.querySelector('.sui-band'), x = b && [...b.querySelectorAll('button')].pop(); if (x) x.click(); });   /* 初めての案内の帯は閉じる */
  await p.waitForTimeout(250);
}
const S = '#vfSeeBtn';
const st = (p) => p.evaluate(() => {
  const vis = (e) => !!e && e.getClientRects().length > 0, x = (s) => document.querySelector(s), f = document.activeElement, sel = [...document.querySelectorAll('.vtab[aria-selected="true"]')];
  return { text: x('.vf-nm').textContent, exp: x('#vfSeeBtn').getAttribute('aria-expanded'), ar: x('.vf-ar').textContent, open: vis(x('.vtab[data-v="std"]')), bar: vis(x('#vfBar')), view: curView, focus: f.id || f.dataset.v || f.tagName,
    sel: sel.map((b) => b.textContent.trim()).join(), minH: x('#sc-list').style.minHeight };
});
const closed = (s) => !s.open && s.exp === 'false' && s.ar === '▾' && s.minH === '';
const match = (s) => s.text === '表示：' + s.sel;
const pick = async (p, v) => { await p.click(S); await p.click('.vtab[data-v="' + v + '"]'); await p.waitForTimeout(400); };
const size = (p, w, h) => p.setViewportSize({ width: w, height: h }).then(() => p.waitForTimeout(250));
const qs = (p) => p.evaluate(() => { const v = (e) => e.getClientRects().length > 0, k = document.querySelector('#rosterKeys'), b = document.querySelector('#vfQ'); return { btn: v(b), keys: v(k), exp: b.getAttribute('aria-expanded'), text: k.textContent }; });
const folded = (q) => q.btn && !q.keys && q.exp === 'false' && /黄色の行＝入院中/.test(q.text);
const onList = (p) => p.evaluate(() => document.querySelector('#sc-list').classList.contains('on'));
/* 貼り付いた見出しと下の帯の間まで送ってから押す（狭い画面や字200%では、見出しが画面の大半を占める）。間に出せなければ false */
const reach = async (p, q) => {
  await p.evaluate((q) => { const h = document.querySelector('.hdr'), b = document.querySelector(q).getBoundingClientRect(); scrollBy(0, b.top - (getComputedStyle(h).position === 'sticky' ? h.offsetHeight : 0) - 4); }, q); await p.waitForTimeout(80);
  const xy = await p.evaluate((q) => { const e = document.querySelector(q), b = e.getBoundingClientRect(), x = b.left + b.width / 2; for (const f of [.5, .25, .75, .1]) { const y = b.top + b.height * f; if (e.contains(document.elementFromPoint(x, y))) return [x, y]; } return null; }, q);
  if (!xy) return false; await p.mouse.click(...xy); await p.waitForTimeout(100); await p.evaluate(() => scrollTo(0, 0)); return true;
};
/* 一覧より上の物どうしの重なり・はみ出し・字の切れ・44px 未満 */
const geo = (p, n, zoom) => p.evaluate(([n, zoom]) => {
  const v = (e) => e.getClientRects().length > 0, r = (e) => e.getBoundingClientRect(), o = [], W = document.documentElement.clientWidth, op = document.querySelector('.vf-open');
  if (!zoom && document.documentElement.scrollWidth > W) o.push(n + ' 横はみ出し ' + document.documentElement.scrollWidth);
  const B = [...document.querySelectorAll('#vfBar button,#vfQ,#filterRow button,#phoLink,#q,.vt-row.vf-open .vtab')].filter(v);
  for (const b of B) { const q = r(b); if (q.height < 44 - .01 || q.width < 44 - .01) o.push(n + ' 小さい ' + b.textContent + q.width + 'x' + q.height); if (q.left < 0 || q.right > W + .5) o.push(n + ' 外 ' + b.textContent + q.right); if (b.tagName === 'BUTTON' && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 4)) o.push(n + ' 切れ ' + b.textContent); }
  const L = B.filter((b) => !op || b.closest('.vf-open,#vfBar,.search-bar')).concat([...document.querySelectorAll('.hdr,.sui-band,#suLoginBand' + (op ? '' : ',#rosterCount,#rosterKeys,#rosterBox'))].filter(v));
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = r(L[i]), b = r(L[j]); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) o.push(n + ' 重なり ' + (L[i].id || L[i].textContent) + '×' + (L[j].id || L[j].className || L[j].textContent)); }
  return o;
}, [n, !!zoom]);

try {
  {
    console.log('■ A 開け閉め（375px）');
    const { ctx, p, errs } = await open(375, 812);
    let s = await st(p);
    t('A1. 初めはボタン1つだけ（段は閉じている）・「表示：標準」', s.bar && closed(s) && match(s) && s.text === '表示：標準', s);
    const top = () => p.evaluate(() => document.querySelector('#rosterBox').getBoundingClientRect().top), top0 = await top();
    await p.click(S); s = await st(p);
    t('A2. 押すと開く（aria-expanded＝true）・一覧の位置は動かない', s.open && s.exp === 'true' && s.ar === '▴' && await top() === top0, s);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'fs-fold-see.png') });
    await p.click(S); t('A3. もう一度押すと閉じる', closed(await st(p)));
    await p.click(S); await p.click('.hdr', { position: { x: 4, y: 4 } }); t('A4. 別の所を押すと閉じる', closed(await st(p)));
    await p.click(S); await p.keyboard.press('Escape'); s = await st(p); t('A5. Esc で閉じて、焦点はボタンへ', closed(s) && s.focus === 'vfSeeBtn', s);
    await pick(p, 'kana'); s = await st(p); t('A6. 選ぶと閉じて、表示が変わり、焦点はボタンへ', closed(s) && s.view === 'kana' && s.focus === 'vfSeeBtn' && match(s), s);
    await p.focus(S); await p.keyboard.press('Enter'); s = await st(p); t('A7. キーボードで開くと、焦点は今の表示へ', s.open && s.focus === 'kana', s);
    await p.keyboard.press('ArrowRight'); s = await st(p); t('A8. 矢印の鍵は選択肢の中を移るだけ（表示は変わらない）', s.focus === 'bday' && s.view === 'kana' && s.open, s);
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); s = await st(p); t('A9. 端まで行くと反対の端へ回る', s.focus === 'std' && s.view === 'kana', s);
    await p.keyboard.press('ArrowUp'); await p.keyboard.press('Tab'); s = await st(p); t('A10. Tab で選択肢の外へ出ると閉じる', closed(s), s);
    await p.focus(S); await p.keyboard.press('Enter'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); s = await st(p);
    t('A11. Enter で選ぶと表示が変わり、閉じて、焦点はボタンへ', closed(s) && s.view === 'fl4' && s.focus === 'vfSeeBtn' && match(s), s);

    console.log('■ B ボタンの字');
    const bad = [];
    for (const v of ['fl2', 'fl4', 'kana', 'bday', 'meal', 'std']) { await pick(p, v); s = await st(p); if (!(closed(s) && match(s) && s.view === v)) bad.push([v, s]); bad.push(...await geo(p, v)); }
    t('B1. 6つのどの表示を選んでも、ボタンの名前が合い、重なり・はみ出しが無い', !bad.length, bad);
    const n = () => p.evaluate(() => document.querySelectorAll('#rosterBox .rrow').length + '/' + document.querySelector('#rosterCount').textContent);
    await p.fill('#q', '見本'); await p.waitForTimeout(300); s = await st(p); t('B2. 検索で絞っても合い、人数も変わる', closed(s) && match(s) && await n() === '3/3名', [s, await n()]);
    await pick(p, 'kana'); t('B3. 表示を変えても、検索の絞り込みは残る', await p.evaluate(() => document.querySelectorAll('#rosterBox .rcard').length) === 3); await pick(p, 'std'); await p.fill('#q', '');
    for (const [f, w] of [['out', '2/2名'], ['all', '14/14名'], ['active', '12/12名']]) { await p.click('#filterRow [data-f="' + f + '"]'); await p.waitForTimeout(250); s = await st(p); t('B4. 「' + { out: '退去', all: 'すべて', active: '在籍' }[f] + '」に切り替えても合う', closed(s) && match(s) && await n() === w, [s, await n()]); }
    await pick(p, 'bday'); await p.reload(); await ready(p); s = await st(p); t('B5. 読み込み直しても、残った表示とボタンの名前が合う', s.view === 'bday' && match(s) && closed(s) && s.text === '表示：🎂 誕生日', s);
    await pick(p, 'std');

    console.log('■ C 幅が変わった時');
    await p.click(S); await size(p, 375, 700); s = await st(p); t('C1. 高さだけの変化（スマホの上下の帯の出入り）では閉じない', s.open && s.exp === 'true', s);
    await size(p, 812, 375); s = await st(p); const pos = await p.evaluate(() => getComputedStyle(document.querySelector('#vfSee')).display);
    t('C2. 開いたまま横にすると（812px）、タブの段に戻り、開いた形が残らない', !s.bar && s.open && s.exp === 'false' && s.minH === '' && pos === 'contents', [s, pos]);
    let q = await qs(p); t('C3. 横にした時、一言は出て「？」は出ない', q.keys && !q.btn, q);
    await p.focus('.vtab[data-v="kana"]'); await size(p, 375, 812); s = await st(p); t('C4. 縦に戻すと畳んだ形に戻り、タブに置いていた焦点はボタンへ移る', s.bar && closed(s) && s.focus === 'vfSeeBtn', s);
    await size(p, 641, 800); const a = await st(p); await size(p, 640, 800); const b = await st(p); t('C5. 境目は 640px', !a.bar && a.open && b.bar && closed(b), [a, b]);
    q = await qs(p); t('C6. 入り切る幅では、一言をはじめから1行で出して「？」は出さない', q.keys && !q.btn, q);
    await size(p, 375, 812); const q0 = await qs(p); await p.click('#vfQ'); const q1 = await qs(p), g1 = await geo(p, '一言'); await p.click('#vfQ');
    t('C7. 入り切らない幅では「？」で開け閉めする', folded(q0) && q1.keys && q1.exp === 'true' && !g1.length && folded(await qs(p)), [q0, q1, g1]);
    await pick(p, 'kana'); q = await qs(p); t('C8. 一言の無い表示では「？」を出さない', !q.btn && !q.keys, q); await pick(p, 'std');
    t('画面のエラー・CSP の違反 0（375px）', !errs.length, errs); await ctx.close();
  }
  {
    console.log('■ D 現場の端末（375px）');
    const { ctx, p, errs } = await open(375, 812, { role: 'field' });
    await p.focus(S); await p.keyboard.press('Enter');
    const l = await p.evaluate(() => [...document.querySelectorAll('.vtab')].filter((b) => b.getClientRects().length).map((b) => b.dataset.v).join());
    t('D1. 誕生日・食形態一覧は、畳んだ中にも出さない', l === 'std,fl2,fl4,kana', l);
    await p.keyboard.press('ArrowLeft'); let s = await st(p); t('D2. 鍵で回っても、隠したタブへは行かない', s.focus === 'kana', s);
    await p.keyboard.press('Enter'); await p.waitForTimeout(300); s = await st(p); t('D3. 選べて、名前が合う', closed(s) && s.view === 'kana' && match(s), s);
    const g = await geo(p, '現場'); t('D4. 重なり・はみ出しが無い', !g.length, g); t('画面のエラー・CSP の違反 0（現場）', !errs.length, errs); await ctx.close();
  }
  for (const mouse of [0, 1]) {
    const nm = mouse ? 'マウス' : '指'; console.log('■ H 外を押した1回は閉じるだけ（' + nm + '・375×667）');
    const { ctx, p, errs } = await open(375, 667, { mouse });
    const at = (x, y) => (mouse ? p.mouse.click(x, y) : p.touchscreen.tap(x, y)).then(() => p.waitForTimeout(350));
    const mid = (q) => p.evaluate((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, q);
    const press = async (q) => at(...await mid(q));
    const row = () => p.evaluate(() => { for (const r of document.querySelectorAll('#rosterBox .rrow')) { const b = r.getBoundingClientRect(), x = b.left + 60, y = b.top + b.height / 2; if (y < innerHeight && r.contains(document.elementFromPoint(x, y))) return [x, y]; } });
    const back = async () => { await p.click('#backBtn'); await p.waitForTimeout(400); await p.evaluate(() => scrollTo(0, 0)); };
    await press(S); const xy = await row(); await at(...xy); let s = await st(p);
    t('H1. 開いたまま行を押すと、閉じるだけで個票は開かない', closed(s) && await onList(p), s);
    await at(...xy); t('H2. もう1回押すと個票が開く', !(await onList(p))); await back();
    await press(S); await press('#q'); s = await st(p); t('H3. 検索欄も1回目は閉じるだけ（文字を打つ所に入らない）', closed(s) && s.focus !== 'q', s);
    await press('#q'); t('H4. 2回目で検索欄に入る', (await st(p)).focus === 'q');
    const bad = [];
    for (const q of ['#vfQ', '#filterRow [data-f="out"]', '#phoLink', '.bnav [data-sc="sync"]', '#btnMaster', '.su-help-link']) {
      await press(S);
      /* 選択肢の下に隠れる物は、選択肢を下へ動かして確かめる */
      if (/vfQ|filterRow|phoLink/.test(q)) await p.evaluate(() => { document.querySelector('.vf-open').style.top = '170px'; });
      const u = p.url(), pages = ctx.pages().length, look = () => p.evaluate(() => [document.querySelector('#vfQ').getAttribute('aria-expanded'), document.querySelector('#filterRow .on').dataset.f, document.querySelector('.scr.on').id, document.querySelector('#mSync').className].join());
      const hit = await p.evaluate(([q, x, y]) => document.querySelector(q).contains(document.elementFromPoint(x, y)), [q, ...await mid(q)]), b4 = await look();
      await press(q); s = await st(p); if (!hit || !closed(s) || await look() !== b4 || p.url() !== u || ctx.pages().length !== pages) bad.push([q, hit, closed(s), b4, await look(), p.url()]);
      await p.evaluate(() => { document.querySelector('#vfSee').style.top = ''; });
    }
    t('H5. 「？」・在籍などのボタン・写真つき一覧の案内・下の帯・見出しのボタンも、1回目は閉じるだけ', !bad.length, bad);
    await press('#vfQ'); t('H6. 2回目は普通に効く（「？」が開く）', (await qs(p)).exp === 'true'); await press('#vfQ');
    await press(S);
    if (mouse) { await p.mouse.move(180, 560); await p.mouse.wheel(0, 200); } else {
      const c = await ctx.newCDPSession(p), pt = (y) => [{ x: 180, y }];
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(560) });
      for (let y = 540; y >= 340; y -= 20) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y) });
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await p.waitForTimeout(700); s = await st(p); const y = await p.evaluate(() => scrollY);
    if (mouse) t('H7. マウス: 送っても選択肢は開いたまま', y > 50 && s.open, [y, s]); else t('H7. 指: 送り始めると閉じる', y > 50 && closed(s), [y, s]);
    if (mouse) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); }
    await at(...await row()); t('H8. 送って閉じた後の1回目の押しは普通に効く（個票が開く）', !(await onList(p))); await back();
    await press(S); await p.focus('#rosterBox .rrow'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    t('H9. キーボードで外の行へ移って Enter は、今までどおり開く', !(await onList(p)) && !errs.length, errs); await ctx.close();
  }
  for (const w of [375, 320]) {
    console.log('■ I 個票から戻った時（' + w + 'px）');
    const { ctx, p, errs } = await open(w, 700); const back = async () => { await p.click('#backBtn'); await p.waitForTimeout(300); };
    await p.click('#rosterBox .rrow >> nth=0'); await p.waitForTimeout(400); const hid = !(await onList(p));
    await p.evaluate(() => renderRoster()); await p.waitForTimeout(100); await back(); let q = await qs(p), s = await st(p);
    t('I1. 裏で描き直されても、戻ると「？」が出て畳まれたまま', hid && folded(q) && closed(s) && match(s), [hid, q, s]);
    await p.click('#vfQ'); await p.click('#rosterBox .rrow >> nth=0'); await p.waitForTimeout(400); await p.evaluate(() => renderRoster()); await p.waitForTimeout(100); await back(); q = await qs(p);
    t('I2. 「？」で開いておいた時は、戻っても開いたまま', q.btn && q.keys && q.exp === 'true', q); await ctx.close();
    const o = await open(w, 700, { q: '?masterId=R03' }); const first = await onList(o.p); await o.p.click('#backBtn'); await o.p.waitForTimeout(400); q = await qs(o.p); const g = await geo(o.p, '帯');
    t('I3. 番号つきで個票から開いて一覧へ戻っても「？」が畳まれ、重なりが無い', !first && folded(q) && !g.length, [first, q, g]);
    t('画面のエラー・CSP の違反 0（I）', !errs.length && !o.errs.length, errs.concat(o.errs)); await o.ctx.close();
  }
  console.log('■ J 見出しの下の帯が出ている時');
  for (const [w, h] of [[375, 812], [320, 568]]) {
    const { ctx, p, errs } = await open(w, h, { band: 1 });
    const seen = await p.evaluate(() => !!document.querySelector('.sui-band') && document.querySelector('.sui-band').getClientRects().length > 0), g = await geo(p, '閉');
    await p.evaluate(() => { const e = document.querySelector('#suLoginBand'); e.hidden = false; if (!e.textContent) e.textContent = '見本の帯の文'; }); g.push(...await geo(p, '2つの帯'));
    await p.click(S); await p.evaluate(() => scrollTo(0, 0)); g.push(...await geo(p, '開')); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'fs-fold-band-' + w + '.png') });
    await p.click('.vtab[data-v="kana"]'); await p.waitForTimeout(300); const s = await st(p);
    t('J. ' + w + 'px: 案内の帯が出ていても重ならず、選べる', seen && !g.length && s.view === 'kana' && closed(s) && !errs.length, [seen, g, s, errs]); await ctx.close();
  }
  console.log('■ F 幅・字の拡大・暗い設定');
  for (const [w, h, o] of [[188, 406, {}], [320, 568, {}], [375, 812, { zoom: 1 }], [320, 568, { zoom: 1 }], [375, 812, { dark: 1 }], [390, 844, {}], [414, 896, {}], [568, 320, {}], [640, 800, {}]]) {
    const { ctx, p, errs } = await open(w, h, o), nm = w + '×' + h + (o.zoom ? ' 字200%' : '') + (o.dark ? ' 暗い設定' : ''), out = [];
    if (o.zoom) { await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await p.setViewportSize({ width: w, height: h - 1 }); await p.waitForTimeout(300); }
    out.push(...await geo(p, '閉', o.zoom));
    if (SHOTS && (o.zoom || o.dark || w === 188)) await p.screenshot({ path: path.join(SHOTS, 'fs-fold-' + nm.replace(/[^0-9a-z]+/gi, '-') + (o.dark ? 'dark' : '') + '.png') });
    if (await p.isVisible('#vfQ')) { if (!await reach(p, '#vfQ')) out.push('「？」が隠れて押せない'); out.push(...await geo(p, '一言', o.zoom)); await reach(p, '#vfQ'); }
    if (!await reach(p, S)) out.push('「表示」が隠れて押せない'); out.push(...await geo(p, '開', o.zoom));
    if (SHOTS && (o.zoom || o.dark)) await p.screenshot({ path: path.join(SHOTS, 'fs-fold-open-' + nm.replace(/[^0-9a-z]+/gi, '-') + (o.dark ? 'dark' : '') + '.png') });
    /* 選択肢の下の端まで送って、下の帯に隠れずに押せる */
    await p.evaluate(() => scrollTo(0, 99999)); await p.waitForTimeout(100);
    if (!await p.evaluate(() => { const l = document.querySelector('.vtab[data-v="meal"]'); let q = l.getBoundingClientRect(); const hd = document.querySelector('.hdr').getBoundingClientRect().bottom; if (q.top < hd) { scrollBy(0, q.top - hd - 4); q = l.getBoundingClientRect(); } return l.contains(document.elementFromPoint(q.left + 12, q.top + q.height / 2)); })) out.push('最後の選択肢が隠れる');
    await reach(p, '.vtab[data-v="fl2"]'); await p.waitForTimeout(300); const s = await st(p); if (s.view !== 'fl2' || !match(s) || !closed(s)) out.push('階別を選べない'); out.push(...await geo(p, '階別', o.zoom));
    t('F. ' + nm + ': はみ出し・字の切れ・重なり・44px 未満・隠れて押せない選択肢が無い', !out.length && !errs.length, out.concat(errs)); await ctx.close();
  }
  console.log('■ G 641px 以上は今までどおり');
  for (const [w, h] of [[820, 1180], [1280, 800]]) {
    const { ctx, p, errs } = await open(w, h, { mouse: 1 }); let s = await st(p); t('G1. ' + w + 'px ではボタンを出さず、タブの段を出す', !s.bar && s.open, s);
    await p.focus('.vtab[data-v="kana"]'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300); s = await st(p); t('G2. ' + w + 'px の矢印の鍵は、移ると表示も変わる', s.view === 'bday' && s.focus === 'bday', s);
    await p.click('.vtab[data-v="fl2"]'); await p.waitForTimeout(300); s = await st(p); t('G3. ' + w + 'px でタブを押しても、焦点はタブのまま', s.view === 'fl2' && s.focus === 'fl2' && !errs.length, [s, errs]); await ctx.close();
  }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); srv.close && srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' フェイスシートのスマホの表示のボタン: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
