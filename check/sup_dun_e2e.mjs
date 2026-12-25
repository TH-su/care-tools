/* check/sup_dun_e2e.mjs — 消耗品管理の「お支払いのご連絡の下書き」と「使った日」と月ごとの回収率を、
 * 本物の画面（supplies.html）と架空の2名で通して確かめる（2026-12-15 本人指示）。
 *
 *   node check/sup_dun_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること:
 *   1. 月ごとの表に「期日内の入金」「連絡の後の入金」が出る（予定日がまだ先の未入金は数えない・連絡の無い月は「—」）
 *   2. 予定日を過ぎた一覧に「ご連絡」の列と「連絡の下書き」が出て、押すと1回目・2回目の下書きが出る
 *      （氏名・対象の月・金額・予定日が入る・期限を切らない・避ける語を使わない）
 *   3. 「写す」はクリップボードへ写すだけで、共通 DB を呼ばない
 *   4. 「使った日を記録する」で sup_dun_put に月・番号・何回目・使った日の4つだけが送られ、一覧と下書きの欄に記録が出る
 *   5. 入金を確かめて読み直すと、予定日を過ぎた一覧から消えて下書きが閉じ、「連絡の後の入金」が 1/1 になる
 *   6. 下書きの文・氏名・金額を端末（localStorage・sessionStorage）に残さない。閉じると文を消す
 *   7. 使った日の関数が無い（準備中）時は、下書きは出せて記録のボタンだけ止まり、「連絡の後の入金」は「—」、入金の札の控えは消えない
 *   8. 下書きの欄を PC（1280px）と iPhone（375px）で横はみ出し 0（--shots があれば撮る）
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。共通 DB の呼び出しは画面のメモリの偽物（invRpc）に差し替える。
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, parseArgs, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/supplies.mjs';

const { chromium } = loadPlaywright();
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const NOW = new Date('2026-12-15T10:00:00+09:00');
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

async function open(opts) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
  await ctx.route(fx.match, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  await ctx.route('https://*.supabase.co/**', (route) => route.abort());
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(NOW);
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  await p.goto(srv.url + '/supplies.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.SUFacility && window.SUFacility.ready() && window.SupPayCalc && window.SupDunCalc && typeof window.invRpc === 'function', null, { timeout: 20000 });
  await p.evaluate((o) => {
    ST.role = 'admin';
    ST.items = [{ id: 'it_1', name: '架空の手袋', units: [{ name: '箱' }, { name: '枚', per: 30 }], billIdx: 0, billType: 'unit', taxRate: 10 }].map(normItem);
    ST.byId = {}; ST.items.forEach((it) => { ST.byId[it.id] = it; });
    ST.prices = {};
    ST.roster = [{ masterId: '901', name: '架空 甲一', active: true }, { masterId: '902', name: '架空 乙二', active: true }];
    ST.rosterOk = true;
    ST.closed = ['2026-11'];
    ST.billMoves = [];
    ST.billNotes = []; ST.billNotesCap = true; ST.billNotesOk = true; ST.billMonth = '2026-11';
    /* 偽の共通 DB: 2名とも 11/30 に渡した。901 は予定日 12/10（過ぎた）、902 は予定日 12/20（まだ先） */
    const DB = window.__db = { calls: [], dun: [], nextId: 1,
      pay: { '2026-11|901': { due: '2026-12-10', paid: null, method: null, amount: null, src: 'hand' }, '2026-11|902': { due: '2026-12-20', paid: null, method: null, amount: null, src: 'hand' } } };
    const bill = { '901': 3000, '902': 1500 };
    window.invRpc = function (fn, args) {
      DB.calls.push([fn, JSON.parse(JSON.stringify(args))]);
      if (fn === 'sup_handover_list') return Promise.resolve({ ok: true, rows: [] });
      if (fn === 'sup_payment_list') {
        const inv = Object.keys(bill).map((r) => ({ ym: '2026-11', resident: r, billed: bill[r], handedOn: '2026-11-30', pay: DB.pay['2026-11|' + r] }));
        const due = inv.filter((x) => x.pay && x.pay.due && !x.pay.paid).map((x) => x.pay.due);
        return Promise.resolve({ ok: true, invoices: inv, orphans: [], due });
      }
      if (o.dunNofn && /^sup_dun_/.test(fn)) return Promise.reject(new Error('INV_NOFN'));
      if (fn === 'sup_dun_list') {
        const rows = DB.dun.filter((r) => !r.void).map((r) => Object.assign({}, r));
        /* 競り合い: 遅れて届く古い答え（幽霊の行つき）を後の答えより後に返す */
        if (DB.slowOnce) { DB.slowOnce = false; rows.push({ id: 999, ym: '2026-11', resident: '901', kind: 2, on: '2026-12-01', by: '古い答え' });
          return new Promise((r) => setTimeout(() => r({ ok: true, rows }), 600)); }
        return Promise.resolve({ ok: true, rows });
      }
      if (fn === 'sup_dun_put') {
        if (DB.failPut) return Promise.reject(new Error('net'));
        if (DB.dun.some((r) => !r.void && r.ym === args.p_ym && r.resident === args.p_resident && r.kind === args.p_kind && r.on === args.p_on)) return Promise.resolve({ ok: true, unchanged: true });
        const id = DB.nextId++;
        DB.dun.push({ id, ym: args.p_ym, resident: args.p_resident, kind: args.p_kind, on: args.p_on, by: '架空 事務所' });
        return Promise.resolve({ ok: true, id });
      }
      if (fn === 'sup_dun_void') {
        const r = DB.dun.find((x) => x.id === args.p_id);
        if (!r) return Promise.resolve({ ok: false, error: 'nofound' });
        r.void = true;
        return Promise.resolve({ ok: true, id: DB.nextId++ });
      }
      return Promise.reject(new Error('INV_NOFN'));
    };
    ST.month = '2026-11';
    showScreen('bill', true);
    document.getElementById('billMonth').value = '2026-11';
    renderBill();
  }, opts || {});
  await p.fill('#payFrom', '2026-10'); await p.fill('#payTo', '2026-11');
  await p.click('#payLoad');
  await p.waitForFunction(() => ST.payListMode === 'ok' && ST.dunMode !== 'loading', null, { timeout: 10000 });
  return { p, ctx, errors };
}
const rowOf = (p, ym) => p.evaluate((y) => {
  const th = Array.from(document.querySelectorAll('#payMonths')[0].closest('table').querySelectorAll('thead th')).map((x) => x.textContent.trim());
  const tr = Array.from(document.querySelectorAll('#payMonths tr')).find((x) => x.cells[0].textContent === y);
  if (!tr) return null;
  return { ontime: tr.cells[th.indexOf('期日内の入金')].textContent, after: tr.cells[th.indexOf('連絡の後の入金')].textContent };
}, ym);
const overRows = (p) => p.evaluate(() => Array.from(document.querySelectorAll('#payOverBody tr')).map((tr) => Array.from(tr.cells).map((c) => c.textContent)));
const stores = (p) => p.evaluate(() => { const a = []; for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) a.push(s.key(i) + '=' + s.getItem(s.key(i))); return a.join('\n'); });

try {
  console.log('— 1〜6. 下書き・写す・使った日・取り消し・割合・競り合い —');
  {
    const { p, ctx, errors } = await open();
    let r11 = await rowOf(p, '2026年11月分'), r10 = await rowOf(p, '2026年10月分');
    t('1-1 11月: 期日内は予定日を過ぎた1通だけを数える（まだ先の902は数えない）', r11 && r11.ontime === '0/1（0%）', r11);
    t('1-2 連絡の無い月は「—」', r11 && r11.after === '—' && r10 && r10.after === '—' && r10.ontime === '—', [r11, r10]);
    const ov = await overRows(p);
    t('2-1 予定日を過ぎた一覧に901だけ・ご連絡は「まだ」', ov.length === 1 && ov[0][1] === '901' && ov[0][5] === 'まだ', ov);
    await p.evaluate(() => Array.from(document.querySelectorAll('#payOverBody button')).find((b) => b.textContent === '連絡の下書き').click());
    const d = await p.evaluate(() => ({ shown: !document.getElementById('payDun').hidden, d1: document.getElementById('payDun1').value, d2: document.getElementById('payDun2').value,
      ttl: document.getElementById('payDunTtl').textContent, on: document.getElementById('payDunOn').value }));
    t('2-2 下書きの欄が開く', d.shown && /架空 甲一 様の 2026年11月/.test(d.ttl), d.ttl);
    t('2-3 1回目: 氏名・対象の月・金額・予定日が入る', /架空 甲一様の2026年11月分の消耗品のご請求（3,000円）/.test(d.d1) && /12月10日/.test(d.d1), d.d1);
    t('2-4 2回目: ご相談と電話へつなぐ', /架空 甲一様の2026年11月分/.test(d.d2) && /ご相談させていただきます/.test(d.d2), d.d2);
    t('2-5 期限を切らず、避ける語を使わない', !/——|先日|よろしく|\d+日まで/.test(d.d1 + d.d2) && /ご都合の良い際に/.test(d.d1));
    t('2-6 使った日は今日で始まる', d.on === '2026-12-15', d.on);
    const before = await p.evaluate(() => window.__db.calls.length);
    await p.click('#payDunCopy1');
    await p.waitForTimeout(200);
    const clip = await p.evaluate(() => navigator.clipboard.readText());
    t('3-1 写すと1回目の文がクリップボードに入る', clip === d.d1, clip.slice(0, 40));
    t('3-2 写すだけでは共通 DB を呼ばない', await p.evaluate((n) => window.__db.calls.length === n, before));
    await wide(p, '下書き', '#payDun');
    await p.click('#payDunSave');
    await p.waitForFunction(() => window.__db.calls.some((c) => c[0] === 'sup_dun_put') && document.querySelectorAll('#payDunLog p button').length === 1, null, { timeout: 5000 });
    const put = await p.evaluate(() => window.__db.calls.find((c) => c[0] === 'sup_dun_put')[1]);
    t('4-1 送るのは月・番号・何回目・使った日の4つだけ', JSON.stringify(put) === '{"p_ym":"2026-11","p_resident":"901","p_kind":1,"p_on":"2026-12-15"}', put);
    t('4-2 下書きの欄に記録が出る', /1回目　2026\/12\/15（架空 事務所）/.test(await p.evaluate(() => document.getElementById('payDunLog').textContent)));
    const ov2 = await overRows(p);
    t('4-3 一覧の「ご連絡」に記録が出る', ov2[0] && ov2[0][5] === '1回目 2026/12/15', ov2);
    r11 = await rowOf(p, '2026年11月分');
    t('4-4 11月の連絡の後: 0/1（0%）', r11.after === '0/1（0%）', r11);
    t('6-1 下書きの文・氏名・金額を端末に残さない', !/架空 甲一|3,000円|消耗品のご請求/.test(await stores(p)));
    /* 2回目の下書きは1回目の日を書く（開き直すと記録から組み立てる） */
    await p.click('#payDunClose');
    t('6-2 閉じると文を消す', await p.evaluate(() => document.getElementById('payDun').hidden && document.getElementById('payDun1').value === '' && document.getElementById('payDun2').value === ''));
    await p.evaluate(() => Array.from(document.querySelectorAll('#payOverBody button')).find((b) => b.textContent === '連絡の下書き').click());
    t('2-7 開き直すと2回目は1回目の日を書き、2回目を選んだ形で始まる', await p.evaluate(() => /12月15日にもご連絡さしあげました/.test(document.getElementById('payDun2').value) && document.getElementById('payDunK2').checked));
    /* 2回目を直して読み直しても、何も変わっていなければ「作り直していません」を出さず、直した文は残る */
    await p.evaluate(() => { const t = document.getElementById('payDun2'); t.value = t.value + '（2を直した）'; });
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok' && ST.dunMode === 'ok', null, { timeout: 5000 });
    t('2-12 何も変わらない読み直しでは「作り直していません」を出さない', await p.evaluate(() => !/直した2回目/.test(document.getElementById('payDunMiss').textContent)
      && /12月15日にもご連絡さしあげました[\s\S]*（2を直した）$/.test(document.getElementById('payDun2').value)));
    /* 予定日を先へ直して読み直すと: 欄は開いたまま・題と文は新しい予定日・送らない知らせ */
    await p.evaluate(() => { window.__db.pay['2026-11|901'] = { due: '2026-12-25', paid: null, method: null, amount: null, src: 'hand' }; });
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok' && ST.dunMode === 'ok' && /12\/25/.test(document.getElementById('payDunTtl').textContent), null, { timeout: 5000 });
    const w = await p.evaluate(() => ({ open: !document.getElementById('payDun').hidden, note: document.getElementById('payDunPaid').textContent, d1: document.getElementById('payDun1').value }));
    t('2-8 予定日を先へ直すと、送らないでくださいの知らせが出る', w.open && /予定日はまだ先です/.test(w.note), w.note);
    t('2-9 直していない1回目は新しい予定日で作り直す', /12月25日/.test(w.d1) && !/12月10日/.test(w.d1), w.d1.slice(0, 120));
    /* 1回目を直してから予定日を戻すと: 直した文は残し、作り直していないことを知らせる */
    await p.evaluate(() => { const t = document.getElementById('payDun1'); t.value = t.value + '（直した）'; window.__db.pay['2026-11|901'] = { due: '2026-12-10', paid: null, method: null, amount: null, src: 'hand' }; });
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok' && ST.dunMode === 'ok' && /12\/10/.test(document.getElementById('payDunTtl').textContent), null, { timeout: 5000 });
    const w2 = await p.evaluate(() => ({ hidden: document.getElementById('payDunPaid').hidden, miss: document.getElementById('payDunMiss').textContent, d1: document.getElementById('payDun1').value }));
    t('2-10 直した1回目は残し、作り直していないことを知らせる', /（直した）$/.test(w2.d1) && /12月25日/.test(w2.d1) && /直した1回目の文は/.test(w2.miss), w2.miss);
    t('2-11 予定日を過ぎた未入金に戻ると、送らない知らせは消える', w2.hidden);
    /* 901 の入金を確かめて読み直す */
    await p.evaluate(() => { window.__db.pay['2026-11|901'] = { due: '2026-12-10', paid: '2026-12-15', method: 'transfer', amount: 3000, src: 'hand' }; });
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok' && ST.dunMode === 'ok' && document.querySelectorAll('#payOverBody tr').length === 0, null, { timeout: 5000 });
    r11 = await rowOf(p, '2026年11月分');
    t('5-1 入金を確かめても下書きの欄は開いたまま・入金済みの一言が出て、記録は残せる', await p.evaluate(() => !document.getElementById('payDun').hidden && !!ST.dunOpen
      && !document.getElementById('payDunPaid').hidden && /入金を確かめました/.test(document.getElementById('payDunPaid').textContent) && !document.getElementById('payDunSave').disabled));
    t('5-2 連絡の後の入金 1/1（100%）・期日内は遅れたので 0/1', r11.after === '1/1（100%）' && r11.ontime === '0/1（0%）', r11);
    /* 記録の失敗は読み込みの文と別の文 */
    await p.evaluate(() => { window.__db.failPut = true; document.getElementById('payDunOn').value = '2026-12-14'; });
    await p.click('#payDunSave');
    await p.waitForFunction(() => !document.getElementById('payDunState').hidden && /記録できませんでした/.test(document.getElementById('payDunState').textContent), null, { timeout: 5000 });
    t('5-3 記録の失敗は「記録できませんでした」（読み込みの文を出さない）', await p.evaluate(() => !/読み込めませんでした/.test(document.getElementById('payDunState').textContent)));
    await p.evaluate(() => { window.__db.failPut = false; });
    /* 取り消し: 窓で OK を押すと sup_dun_void に番号だけが送られ、記録が消える */
    await p.evaluate(() => document.querySelector('#payDunLog p button').click());
    const okb = p.locator('.sud-dlg .sud-btn.pri:visible');
    await okb.waitFor({ timeout: 5000 });
    await p.waitForTimeout(400);                         /* 開いてすぐの押し間違いの守り（su-dialog の 350ms）より後に押す */
    await okb.click();
    await p.waitForFunction(() => window.__db.calls.some((c) => c[0] === 'sup_dun_void') && ST.dunMode === 'ok' && document.querySelectorAll('#payDunLog p button').length === 0, null, { timeout: 5000 });
    const vd = await p.evaluate(() => window.__db.calls.find((c) => c[0] === 'sup_dun_void')[1]);
    t('5-4 取り消しで送るのは番号だけ', JSON.stringify(vd) === '{"p_id":1}', vd);
    r11 = await rowOf(p, '2026年11月分');
    t('5-5 取り消すと連絡の後の入金は「—」に戻る', r11.after === '—', r11);
    /* 競り合い: 先に出した読み込みの答えが後から届いても使わない */
    await p.evaluate(() => { window.__db.slowOnce = true; dunReload(); dunReload(); });
    await p.waitForTimeout(900);
    t('5-6 遅れて届いた古い使った日の答えを捨てる', await p.evaluate(() => ST.dunMode === 'ok' && !ST.dunRows.some((r) => r.by === '古い答え')));
    t('ページの例外 0', errors.length === 0, errors);
    await ctx.close();
  }
  console.log('— 7. 使った日の関数が無い時 —');
  {
    const { p, ctx, errors } = await open({ dunNofn: true });
    const r11 = await rowOf(p, '2026年11月分');
    t('7-1 連絡の後の入金は「—」・期日内は出す', r11.after === '—' && r11.ontime === '0/1（0%）', r11);
    t('7-2 準備中の一言が出る', /まだ準備中です（下書きは出せます）/.test(await p.evaluate(() => document.getElementById('payDunModeNote').textContent)));
    await p.evaluate(() => Array.from(document.querySelectorAll('#payOverBody button')).find((b) => b.textContent === '連絡の下書き').click());
    t('7-3 下書きは出せて、記録のボタンは止まる', await p.evaluate(() => !document.getElementById('payDun').hidden && /3,000円/.test(document.getElementById('payDun1').value) && document.getElementById('payDunSave').disabled));
    t('7-4 入金の札の控えは消えない', await p.evaluate(() => !!localStorage.getItem('sup_menu_due')));
    t('ページの例外 0', errors.length === 0, errors);
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.close();
}
async function wide(p, name, sel) {
  for (const w of [1280, 375]) {
    await p.setViewportSize({ width: w, height: 900 });
    await new Promise((r) => setTimeout(r, 150));
    const o = await p.evaluate((q) => {
      const d = document.documentElement, el = document.querySelector(q);
      const r = el ? el.getBoundingClientRect() : null;
      return { page: d.scrollWidth - d.clientWidth, right: r ? Math.round(r.right - d.clientWidth) : null, shown: !!(el && r.width > 0) };
    }, sel);
    t('8 ' + name + '（' + w + 'px）横はみ出し 0', o.shown && o.page <= 0 && o.right <= 0, o);
    if (shots) await p.locator(sel).screenshot({ path: path.join(shots, 'sup-dun-' + name + '-' + w + '.png') });
  }
  await p.setViewportSize({ width: 1280, height: 900 });
}
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
