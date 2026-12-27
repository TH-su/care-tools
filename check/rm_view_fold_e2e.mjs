/* check/rm_view_fold_e2e.mjs — 入居者マスタのスマホで「見る」「帳票」のタブの段を2つのボタンに畳む形（案B・代表者の決定 2026-12-27）を、本物の画面と架空データで通す。
 *
 *   node check/rm_view_fold_e2e.mjs [--shots <置き場所>]
 *
 * 確かめること（通信は全部横取りし、外へは出ない。入居者は check/fixtures/resident-master.mjs の架空の16名）:
 *   A. 開け閉め: 押す・選ぶ・別の所を押す・Esc・Tab で外へ出る。aria-expanded・焦点の戻り先・同時に開くのは1つ
 *   H. 開いたまま外を押した1回は閉じるだけ（行・ほかのボタン・検索欄・リンクは動かない）。送った後の1回目の押しは普通に効く（指とマウスの両方）
 *   B. ボタンの字と赤い丸が、選んだ表示・検索・退去／すべて・一括編集から戻った後・読み込み直しの後も、今の状態と合う
 *   C. 幅をまたぐ・端末を横にする: 開いたままの選択肢が残らない。高さだけの変化では閉じない
 *   D. 管理者だけの「収支の見通し」は、管理者の時だけ畳んだ中に出る
 *   E. 保存していない変更の確かめの窓で「いいえ」にすると、ボタンの字は前の表示のまま・焦点はボタンへ戻る
 *   F. 幅 188〜640px・字の拡大 200%・暗い設定で、横はみ出し・字の切れ・44px 未満が無い
 *   I. 詳細を開いている裏で一覧が描き直されても、戻った時に「？」が出て、行の色と印の意味は畳まれたまま
 *   G. 641px 以上ではボタンを出さず、2段のタブと矢印の鍵は今までどおり
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? process.argv[si + 1] : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };

/* 名簿の先頭の1名を入院中にする（「黄色の行＝入院中」の一言が出る） */
const hosp = (r) => { const x = JSON.parse(JSON.stringify(r)); if (x.roster && x.roster[0]) x.roster[0].hospitalized = true; return x; };
async function open(w, h, o = {}) {
  const phone = w <= 640;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: phone && !o.mouse, hasTouch: phone && !o.mouse, colorScheme: o.dark ? 'dark' : 'light', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  const who = o.admin ? { role: 'admin', mfa: true } : { role: 'office', mfa: false };
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || /^(data|blob):/.test(u)) return route.continue();
    if (u.startsWith('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/')) {
      let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(o.hosp ? hosp(fx.respond(b)) : fx.respond(b)) });
    }
    if (u.includes('.supabase.co/')) {
      if (route.request().method() !== 'OPTIONS' && /my_account|app_access_mine|allowed_accounts/.test(u)) {
        const v = /my_account/.test(u) ? who : /allowed_accounts/.test(u) ? { role: who.role, label: '' } : { ok: true, role: who.role, rules: null, mine: null, updatedAt: null };
        return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(v) });
      }
      return fx.routes[0].handle(route);
    }
    return route.abort();
  });
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e', '1'); } }, { ...fx.storage });
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 200)));
  p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.clock.setFixedTime(new Date('2026-01-14T10:00:00+09:00'));
  await p.goto(srv.url + '/resident-master.html' + (o.q || ''));
  await ready(p);
  return { ctx, p, errs };
}
async function ready(p) {
  await p.waitForFunction(() => document.querySelector('#rosterBox .rrow,#rosterBox .rcard,#rosterBox table'), null, { timeout: 20000 });
  await p.waitForFunction(() => document.querySelector('.vtab[data-v="cert"] .vt-badge'), null, { timeout: 20000 });
  await p.evaluate(() => { const b = document.querySelector('.sui-band'), x = b && [...b.querySelectorAll('button')].pop(); if (x) x.click(); });   /* 初めての案内の帯は閉じる */
  await p.waitForTimeout(300);
}
const S = '#vfSeeBtn', R = '#vfRepBtn';
const st = (p) => p.evaluate(() => {
  const vis = (e) => !!e && e.getClientRects().length > 0, x = (s) => document.querySelector(s), f = document.activeElement;
  const one = (b) => ({ text: x(b).querySelector('.vf-nm').textContent, badge: (x(b).querySelector('.vt-badge') || {}).textContent || '', exp: x(b).getAttribute('aria-expanded'), said: x(b).getAttribute('aria-label'), on: x(b).dataset.on });
  const sel = [...document.querySelectorAll('.vtab[aria-selected="true"]')], cb = x('.vtab[data-v="cert"] .vt-badge');
  return { see: one('#vfSeeBtn'), rep: one('#vfRepBtn'), seeOpen: vis(x('#vfSee')), repOpen: vis(x('#vfRep')), bar: vis(x('#vfBar')), view: curView, focus: f.id || f.dataset.v || f.tagName,
    sel: sel.map((b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim()).join(), selIn: sel[0] && sel[0].closest('.vt-row').id, cert: cb ? cb.textContent : '', minH: x('#sc-list').style.minHeight };
});
const closed = (s) => !s.seeOpen && !s.repOpen && s.see.exp === 'false' && s.rep.exp === 'false' && s.minH === '';
/* ボタンの字が今の状態と合うか: 選んでいるタブの名前が片方だけに出て、赤い丸は「帳票」を選んでいない間と「認定期限」を選んでいる間だけ */
const match = (s) => {
  const inSee = s.selIn === 'vfSee';
  return s.see.text === (inSee ? '表示：' + s.sel : '表示') && s.rep.text === (inSee ? '帳票' : '帳票：' + s.sel) && s.see.on === (inSee ? '1' : '0') && s.rep.on === (inSee ? '0' : '1')
    && s.see.badge === '' && s.rep.badge === (inSee || s.view === 'cert' ? s.cert : '');
};
const pick = async (p, v) => { await p.click(await p.evaluate((x) => document.querySelector('.vtab[data-v="' + x + '"]').closest('.vt-row').id === 'vfRep', v) ? R : S); await p.click('.vtab[data-v="' + v + '"]'); await p.waitForTimeout(500); };
const size = (p, w, h) => p.setViewportSize({ width: w, height: h }).then(() => p.waitForTimeout(250));

try {
  {
    console.log('■ A 開け閉め（375px）');
    const { ctx, p, errs } = await open(375, 812);
    let s = await st(p);
    t('A1. 初めは2つのボタンだけ（段は閉じている）・「表示：標準」・「帳票」に認定期限の人数', s.bar && closed(s) && match(s) && s.see.text === '表示：標準' && +s.rep.badge > 0, s);
    t('A2. 読み上げは「帳票：認定期限（… n名）」＝数字だけにしない', /^帳票：認定期限（.*\d+名）$/.test(s.rep.said || ''), s.rep.said);
    const top = () => p.evaluate(() => document.querySelector('#rosterBox').getBoundingClientRect().top), top0 = await top();
    await p.click(S); s = await st(p);
    t('A3. 「表示」を押すと開く（aria-expanded＝true）・一覧の位置は動かない', s.seeOpen && !s.repOpen && s.see.exp === 'true' && await top() === top0, s);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'rm-fold-see.png') });
    await p.click(R); s = await st(p);
    t('A4. 続けて「帳票」を押すと、開くのは「帳票」だけ', !s.seeOpen && s.repOpen && s.see.exp === 'false' && s.rep.exp === 'true', s);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'rm-fold-rep.png') });
    await p.click(R); t('A5. 開いているボタンをもう一度押すと閉じる', closed(await st(p)));
    await p.click(R); await p.click('.hdr', { position: { x: 4, y: 4 } }); t('A6. 別の所を押すと閉じる', closed(await st(p)));
    await p.click(S); await p.keyboard.press('Escape'); s = await st(p);
    t('A7. Esc で閉じて、焦点は押したボタンへ', closed(s) && s.focus === 'vfSeeBtn', s);
    await p.click(S); await p.click('.vtab[data-v="kana"]'); await p.waitForTimeout(400); s = await st(p);
    t('A8. 選ぶと閉じて、表示が変わり、焦点はボタンへ', closed(s) && s.view === 'kana' && s.focus === 'vfSeeBtn' && match(s), s);
    await p.focus(R); await p.keyboard.press('Enter'); s = await st(p);
    t('A9. キーボードで開くと、焦点は選択肢の先頭へ', s.repOpen && s.focus === 'meal', s);
    await p.keyboard.press('ArrowRight'); s = await st(p);
    t('A10. 矢印の鍵は選択肢の中を移るだけ（表示は変わらない）', s.focus === 'cm' && s.view === 'kana' && s.repOpen, s);
    await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); s = await st(p);
    t('A11. 端まで行くと反対の端へ回る（ほかの段へは行かない）', s.focus === 'pho', s);
    await p.keyboard.press('Tab'); s = await st(p); t('A12. Tab で選択肢の外へ出ると閉じる', closed(s), s);
    await p.focus(R); await p.keyboard.press('Enter'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Enter'); await p.waitForTimeout(500); s = await st(p);
    t('A13. Enter で選ぶと表示が変わり、閉じて、焦点は「帳票」へ', closed(s) && s.view === 'cm' && s.focus === 'vfRepBtn' && match(s), s);

    console.log('■ B ボタンの字と赤い丸');
    const bad = [];
    for (const v of await p.$$eval('.vtab:not([hidden])', (l) => l.map((b) => b.dataset.v))) { await pick(p, v); s = await st(p); if (!(closed(s) && match(s) && s.view === v)) bad.push([v, s]); }
    t('B1. どの表示を選んでも、ボタンの名前と赤い丸が今の表示と合う', !bad.length, bad[0]);
    await pick(p, 'std');
    const same = async (n) => { s = await st(p); t(n, closed(s) && match(s) && s.see.text === '表示：標準' && +s.rep.badge > 0, s); };
    await p.fill('#q', '見本'); await p.waitForTimeout(400); await same('B2. 検索で絞っても合う'); await p.fill('#q', '');
    for (const f of ['out', 'all', 'active']) { await p.click('#filterRow [data-f="' + f + '"]'); await p.waitForTimeout(300); await same('B3. 「' + { out: '退去', all: 'すべて', active: '在籍' }[f] + '」に切り替えても合う'); }
    await p.evaluate(() => { const b = document.querySelector('.vtab[data-v="cert"] .vt-badge'), n = String(+b.textContent + 1); b.textContent = n; b.closest('.vtab').setAttribute('aria-label', '認定期限（' + n + '名）'); });
    await p.waitForTimeout(50); await same('B4. 人数が変わると「帳票」の赤い丸も変わる'); await p.evaluate(() => certBadgePaint_()); await p.waitForTimeout(50); await same('B4b. 数え直しても合う');
    await pick(p, 'meal'); await p.evaluate(() => setView('mf')); await p.waitForTimeout(500); s = await st(p);
    t('B5. 食形態の配布用を見ている間は「帳票：🍚 食形態」', s.view === 'mf' && match(s) && /食形態/.test(s.rep.text), s);
    await pick(p, 'bday'); await p.reload(); await ready(p); s = await st(p);
    t('B6. 読み込み直しても、残った表示とボタンの名前が合う', s.view === 'bday' && match(s) && s.see.text === '表示：誕生日', s);
    await pick(p, 'std'); await p.click('#bulkOpen'); await p.waitForFunction(() => document.querySelector('#mBulk').classList.contains('on') && !document.querySelector('#bulkClose').disabled, null, { timeout: 15000 });
    await p.click('#bulkClose'); await p.waitForFunction(() => !document.querySelector('#mBulk').classList.contains('on'), null, { timeout: 8000 }); await p.waitForTimeout(300);
    await same('B7. 一括編集から一覧へ戻っても合う');

    console.log('■ C 幅が変わった時');
    await p.click(R); await size(p, 375, 700); s = await st(p);
    t('C1. 高さだけの変化（スマホの上下の帯の出入り）では閉じない', s.repOpen && s.rep.exp === 'true', s);
    await size(p, 812, 375); s = await st(p);
    const rows = () => p.evaluate(() => [...document.querySelectorAll('.vt-row')].map((r) => { const c = getComputedStyle(r); return c.position + c.display; }).join());
    t('C2. 開いたまま横にすると（812px）、2段のタブに戻り、開いた形が残らない', !s.bar && s.seeOpen && s.repOpen && await rows() === 'staticflex,staticflex' && s.rep.exp === 'false' && s.minH === '', [s, await rows()]);
    t('C3. 横にした時、一言は出て「？」は出ない', await p.evaluate(() => { const v = (e) => e.getClientRects().length > 0, k = document.querySelector('#rosterKeys'); return v(k) && !k.matches('.vf-shut,.vf-two') && !v(document.querySelector('#vfQ')); }));
    await p.focus('.vtab[data-v="kana"]'); await size(p, 375, 812); s = await st(p);
    t('C4. 縦に戻すと畳んだ形に戻り、タブに置いていた焦点はボタンへ移る', s.bar && closed(s) && match(s) && s.focus === 'vfSeeBtn', s);
    await size(p, 641, 800); const w641 = await st(p); await size(p, 640, 800); const w640 = await st(p);
    t('C5. 境目は 640px（641px は2段のタブ・640px はボタン）', !w641.bar && w641.seeOpen && w640.bar && closed(w640), [w641.bar, w640.bar]);
    await size(p, 375, 812);
    const q = () => p.evaluate(() => { const v = (e) => e.getClientRects().length > 0; return [v(document.querySelector('#vfQ')), v(document.querySelector('#rosterKeys')), document.querySelector('#vfQ').getAttribute('aria-expanded')].join(); });
    await p.evaluate(() => rrKeys_(['黄色の行＝入院中', '欠け＝決めた項目に空きがある方'])); await p.waitForTimeout(100);   /* 印の意味は、当たる方がいる時だけ画面が出す。ここでは両方の文を出す */
    const q0 = await q(); await p.click('#vfQ'); const q1 = await q(); await p.click('#vfQ');
    t('C6. 行の色と印の意味は、入り切らない幅では「？」で開け閉めする', q0 === 'true,false,false' && q1 === 'true,true,true' && await q() === q0, [q0, q1]);
    await size(p, 600, 800); t('C7. 入り切る幅では、はじめから1行で出して「？」は出さない', /^false,true/.test(await q()), await q());

    console.log('■ E 保存していない変更の確かめ');
    await size(p, 375, 812); await pick(p, 'md');
    await p.evaluate(() => { mdDirty = true; }); await p.click(S); await p.click('.vtab[data-v="std"]'); await p.waitForTimeout(400);
    const dlg = await p.evaluate(() => { const f = document.activeElement; return { on: !!f.closest('dialog,[role="dialog"],[role="alertdialog"]'), t: f.textContent }; });
    t('E1. 確かめの窓が出て、焦点は窓の中（ボタンが奪わない）', dlg.on, dlg);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400); s = await st(p);
    t('E2. やめると、表示もボタンの名前も前のまま・焦点はボタンへ戻る', s.view === 'md' && match(s) && closed(s) && s.focus === 'vfSeeBtn', s);
    await p.evaluate(() => { mdDirty = false; });
    t('D1. 事務所のログインでは、畳んだ中に収支の見通しが出ない', await p.click(S).then(() => p.isHidden('.vtab[data-v="rev"]')));
    t('画面のエラー・CSP の違反 0（375px）', !errs.length, errs); await ctx.close();
  }
  for (const mouse of [0, 1]) {
    const nm = mouse ? 'マウス' : '指'; console.log('■ H 外を押した1回は閉じるだけ（' + nm + '・375×667）');
    const { ctx, p, errs } = await open(375, 667, { mouse });
    const at = (x, y) => (mouse ? p.mouse.click(x, y) : p.touchscreen.tap(x, y)).then(() => p.waitForTimeout(350));
    const mid = (q) => p.evaluate((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, q);
    const press = async (q) => at(...await mid(q));
    /* 開いた選択肢と下の帯に隠れていない行 */
    const row = () => p.evaluate(() => { for (const r of document.querySelectorAll('#rosterBox .rrow')) { const b = r.getBoundingClientRect(), x = b.left + 60, y = b.top + b.height / 2; if (y < innerHeight && r.contains(document.elementFromPoint(x, y))) return [x, y]; } });
    const onList = () => p.evaluate(() => document.querySelector('#sc-list').classList.contains('on'));
    await press(R); const xy = await row(); await at(...xy); let s = await st(p);
    t('H1. ' + nm + ': 開いたまま行を押すと、閉じるだけで詳細は開かない', closed(s) && await onList(), s);
    await at(...xy); t('H2. ' + nm + ': もう1回押すと詳細が開く', !(await onList()));
    await p.click('.bnav [data-sc="list"]'); await p.waitForTimeout(400);
    await press(S); await press(R); s = await st(p); t('H3. ' + nm + ': 開いたままもう一方のボタンを押すと、今までどおり切り替わる', s.repOpen && !s.seeOpen, s);
    await press('#q'); s = await st(p); t('H4. ' + nm + ': 検索欄は1回目は閉じるだけ（文字を打つ所に入らない）', closed(s) && s.focus !== 'q', s);
    await press('#q'); t('H4b. ' + nm + ': 2回目で検索欄に入る', (await st(p)).focus === 'q');
    await press('#bulkOpen'); await p.waitForTimeout(300); t('H5. ' + nm + ': 閉じている時の1回目は普通に効く（一括編集）', await p.evaluate(() => document.querySelector('#mBulk').classList.contains('on')));
    await p.waitForFunction(() => !document.querySelector('#bulkClose').disabled); await p.click('#bulkClose'); await p.waitForTimeout(300);
    /* 選択肢に隠れない所のボタンとリンク。「？」と在籍などは選択肢の下に隠れるので、選択肢の無い所へ動かして確かめる */
    await p.evaluate(() => { rrKeys_(['黄色の行＝入院中', '欠け＝決めた項目に空きがある方']); }); await p.waitForTimeout(150);
    const bad = [];
    for (const q of ['#vfQ', '#filterRow [data-f="out"]', '#bulkOpen', '.bnav [data-sc="new"]', '.su-help-link']) {
      await press(R);
      if (/vfQ|filterRow/.test(q)) await p.addStyleTag({ content: '.vt-row.vf-open{top:60px !important}' }).then((h) => h.evaluate((e) => { e.id = 'tmpTop'; }));
      const u = p.url(), look = () => p.evaluate(() => [document.querySelector('#vfQ').getAttribute('aria-expanded'), document.querySelector('#filterRow .on').dataset.f, document.querySelector('#mBulk').classList.contains('on'), document.querySelector('.scr.on').id].join());
      const hit = await p.evaluate(([q, x, y]) => document.querySelector(q).contains(document.elementFromPoint(x, y)), [q, ...await mid(q)]), b4 = await look();
      await press(q); s = await st(p); if (!hit || !closed(s) || await look() !== b4 || p.url() !== u) bad.push([q, hit, closed(s), b4, await look(), p.url()]);
      await p.evaluate(() => { const e = document.querySelector('#tmpTop'); if (e) e.remove(); });
    }
    t('H6. ' + nm + ': 「？」・在籍などのボタン・一括編集・下の帯・リンクも、1回目は閉じるだけ', !bad.length, bad);
    await press('#vfQ'); t('H6b. ' + nm + ': 2回目は普通に効く（「？」が開く）', await p.getAttribute('#vfQ', 'aria-expanded') === 'true'); await press('#vfQ');
    await press(R);
    if (mouse) { await p.mouse.move(180, 560); await p.mouse.wheel(0, 200); } else {
      const c = await ctx.newCDPSession(p), pt = (y) => [{ x: 180, y }];
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(560) });
      for (let y = 540; y >= 340; y -= 20) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y) });
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await p.waitForTimeout(700); s = await st(p); const y = await p.evaluate(() => scrollY);
    if (mouse) t('H7. マウス: 送っても選択肢は開いたまま', y > 50 && s.repOpen, [y, s]); else t('H7. 指: 送り始めると閉じる', y > 50 && closed(s), [y, s]);
    if (mouse) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); }
    await at(...await row()); t('H8. ' + nm + ': 送って閉じた後の1回目の押しは普通に効く（詳細が開く）', !(await onList()));
    await p.click('.bnav [data-sc="list"]'); await p.waitForTimeout(400); await p.evaluate(() => scrollTo(0, 0));
    await press(R); await p.focus('#rosterBox .rrow'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    t('H9. ' + nm + ': キーボードで外の行へ移って Enter は、今までどおり開く', !(await onList()) && !errs.length, errs);
    await ctx.close();
  }
  {
    console.log('■ I 詳細を開いている裏で一覧が描き直された時（320px）');
    const { ctx, p, errs } = await open(320, 568, { hosp: 1 });
    const q = () => p.evaluate(() => { const v = (e) => e.getClientRects().length > 0, k = document.querySelector('#rosterKeys'), b = document.querySelector('#vfQ'); return { btn: v(b), keys: v(k), exp: b.getAttribute('aria-expanded'), text: k.textContent }; });
    const list = () => p.evaluate(() => document.querySelector('#sc-list').classList.contains('on'));
    const back = async () => { await p.click('#backBtn'); await p.waitForTimeout(300); };
    const q0 = await q();
    t('I1. はじめは「？」が出て、行の色と印の意味は畳まれている', q0.btn && !q0.keys && q0.exp === 'false' && /黄色の行＝入院中/.test(q0.text), q0);
    await p.click('#rosterBox .rrow >> nth=0'); await p.waitForTimeout(400); const hid = !(await list());
    await p.evaluate(() => renderRoster()); await p.waitForTimeout(100); await back(); const q1 = await q();
    t('I2. 詳細を開いている裏で描き直されても、戻ると「？」が出て畳まれたまま', hid && await list() && q1.btn && !q1.keys && q1.exp === 'false', [hid, q1]);
    await p.click('#vfQ'); await p.click('#rosterBox .rrow >> nth=0'); await p.waitForTimeout(400); await p.evaluate(() => renderRoster()); await p.waitForTimeout(100); await back(); const q2 = await q();
    t('I3. 「？」で開いておいた時は、戻っても開いたまま（「？」は残り、押すと畳める）', q2.btn && q2.keys && q2.exp === 'true' && await p.click('#vfQ').then(q).then((x) => !x.keys), q2);
    t('画面のエラー・CSP の違反 0（I）', !errs.length, errs); await ctx.close();
  }
  {
    console.log('■ D 管理者');
    const { ctx, p, errs } = await open(375, 812, { admin: true });
    await p.waitForFunction(() => !document.querySelector('.vtab[data-v="rev"]').hidden, null, { timeout: 15000 });
    await p.click(S); t('D2. 管理者では、畳んだ中に収支の見通しが出る', await p.isVisible('.vtab[data-v="rev"]'));
    await p.click('.vtab[data-v="rev"]'); await p.waitForTimeout(800); let s = await st(p);
    const g = await p.evaluate(() => { const r = (x) => document.querySelector(x).getBoundingClientRect(), a = r('#vfSeeBtn'), b = r('#vfRepBtn'), n = document.querySelector('#vfSeeBtn .vf-nm'); return { row: Math.abs(a.top - b.top) < 1, right: b.right, cut: n.scrollWidth > n.clientWidth + 1 }; });
    t('D3. 長い名前でもボタンは1行に2つ並び、名前が切れない', s.view === 'rev' && match(s) && g.row && g.right <= 375 && !g.cut, [s, g]);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'rm-fold-rev.png') });
    t('画面のエラー・CSP の違反 0（管理者）', !errs.length, errs); await ctx.close();
  }
  console.log('■ F 幅・字の拡大・暗い設定');
  for (const [w, h, o] of [[188, 406, {}], [320, 568, {}], [375, 812, { zoom: 1 }], [320, 568, { zoom: 1 }], [375, 812, { dark: 1 }], [414, 896, {}], [430, 932, {}], [568, 320, {}], [640, 800, {}]]) {
    const { ctx, p, errs } = await open(w, h, o), nm = w + '×' + h + (o.zoom ? ' 字200%' : '') + (o.dark ? ' 暗い設定' : '');
    const out = [];
    const geo = (n) => p.evaluate(([n, zoom]) => {
      const v = (e) => e.getClientRects().length > 0, r = (e) => e.getBoundingClientRect(), o = [], W = document.documentElement.clientWidth;
      const B = [...document.querySelectorAll('#vfBar button,#vfQ,#filterRow button,.vt-row.vf-open .vtab')].filter(v);
      if (!zoom && document.documentElement.scrollWidth > W) o.push(n + ' 横はみ出し ' + document.documentElement.scrollWidth);
      for (const b of B) { const q = r(b); if (q.height < 44 - .01) o.push(n + ' 低い ' + b.textContent + q.height); if (q.left < 0 || q.right > W + .5) o.push(n + ' 外 ' + b.textContent + q.right); if (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 4) o.push(n + ' 切れ ' + b.textContent); }
      const L = B.filter((b) => !document.querySelector('.vf-open') || b.closest('.vf-open,#vfBar')).concat([...document.querySelectorAll('#rosterCount')].filter((e) => v(e) && !document.querySelector('.vf-open')));
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = r(L[i]), b = r(L[j]); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) o.push(n + ' 重なり ' + L[i].textContent + '×' + L[j].textContent); }
      return o;
    }, [n, !!o.zoom]);
    if (o.zoom) { await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await p.setViewportSize({ width: w, height: h - 1 }); await p.waitForTimeout(300); }
    out.push(...await geo('閉'));
    if (SHOTS && (o.zoom || o.dark || w === 188)) await p.screenshot({ path: path.join(SHOTS, 'rm-fold-' + nm.replace(/[^0-9a-z]+/gi, '-') + (o.dark ? 'dark' : '') + '.png') });
    for (const b of [S, R]) {
      await p.click(b); out.push(...await geo(b));
      /* 選択肢の下の端まで送って、下の帯に隠れずに押せる */
      const l = p.locator('.vt-row.vf-open .vtab:not([hidden])').last(); await p.evaluate(() => scrollTo(0, 99999)); await p.waitForTimeout(100);
      const ok = await p.evaluate(() => { const l = [...document.querySelectorAll('.vt-row.vf-open .vtab:not([hidden])')].pop(); let q = l.getBoundingClientRect(); const hd = document.querySelector('.hdr').getBoundingClientRect().bottom; if (q.top < hd) { scrollBy(0, q.top - hd - 4); q = l.getBoundingClientRect(); } return l.contains(document.elementFromPoint(q.left + 12, q.top + q.height / 2)); });
      if (!ok) out.push(b + ' 最後の選択肢が隠れる'); await l.count(); await p.keyboard.press('Escape'); await p.evaluate(() => scrollTo(0, 0));
    }
    await pick(p, 'pho'); out.push(...(await geo('写真つき一覧')).filter((x) => !/横はみ出し/.test(x))); await pick(p, 'fl2'); out.push(...await geo('階別（左右）'));
    t('F. ' + nm + ': はみ出し・字の切れ・重なり・44px 未満・隠れて押せない選択肢が無い', !out.length, out); if (errs.length) t(nm + ' 画面のエラー 0', false, errs);
    await ctx.close();
  }
  {
    console.log('■ G 641px 以上は今までどおり');
    for (const [w, h] of [[820, 1180], [1280, 800]]) {
      const { ctx, p, errs } = await open(w, h, { mouse: 1 }); let s = await st(p);
      t('G1. ' + w + 'px ではボタンを出さず、2段のタブを出す', !s.bar && s.seeOpen && s.repOpen, s);
      await p.focus('.vtab[data-v="miss"]'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); s = await st(p);
      t('G2. ' + w + 'px の矢印の鍵は、段をまたいで移り、表示も変わる', s.view === 'meal' && s.focus === 'meal', s);
      await p.click('.vtab[data-v="kana"]'); await p.waitForTimeout(300); s = await st(p);
      t('G3. ' + w + 'px でタブを押しても、焦点はタブのまま', s.view === 'kana' && s.focus === 'kana', s);
      t('画面のエラー・CSP の違反 0（' + w + 'px）', !errs.length, errs); await ctx.close();
    }
  }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); srv.close && srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' 入居者マスタのスマホの表示・帳票のボタン: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
