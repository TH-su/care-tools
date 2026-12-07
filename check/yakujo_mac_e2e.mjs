/* check/yakujo_mac_e2e.mjs — 入居者マスタ「📥 薬情の取り込み」の、薬情よみとりの Mac ごとの最後に読んだ時刻の欄（2026-12-07 本人指示・日数の目安は仮置き）を、
 * 本物の画面（resident-master.html）と架空の結果のファイルで通して確かめる。
 *
 *   node check/yakujo_mac_e2e.mjs
 *
 * 確かめること:
 *   1. 取り込みを開くと、共通 DB の一覧（yakujo_mac_list）を読んで Mac ごとに新しい順で出す。14日を過ぎた Mac は ⚠ の行
 *   2. 印のある結果のファイル（薬情よみとり 1.4）を開くと、yakujo_mac_note へ印・呼び名・版・作った時刻の4つだけを送り、一覧を読み直す
 *   3. 印の無い前の版の結果のファイルでは何も送らず、取り込みは今までどおり振り分けへ進む
 *   4. 共通 DB にまだ口が無い（PGRST202）時は「まだ使えません」と出し、取り込みは止めない
 *   5. 現場の端末へ切り替わったら欄を消す
 * ★架空データだけ。共通 DB は画面の中の偽物（SUAuth）で答え、外へは出ない。
 */
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const NOW = Date.now();
const iso = (msAgo) => new Date(NOW - msAgo).toISOString();
const ROWS = [
  { mac: 'aaaaaaaaaaaaaaaa', name: '架空の Mac 1', ver: '1.4', last_run_at: iso(20 * 86400000) },
  { mac: 'bbbbbbbbbbbbbbbb', name: '架空の Mac 2', ver: '1.4', last_run_at: iso(3600000) },
];
const result = (reader) => JSON.stringify({ kind: 'yakujo-yomitori', v: 1, createdAt: new Date(NOW - 600000).toISOString().replace(/\.\d+Z$/, 'Z'), reader,
  docs: [{ no: 1, file: '架空.jpg', type: 'photo', error: '', pagesTotal: 1, pages: [{ no: 1, w: 1000, h: 1400, img: '', codes: { qr: 0, other: 0 },
    lines: [{ t: '架空 太郎 様', x: 0.1, y: 0.1, w: 0.3, h: 0.02, c: 1 }] }] }], skipped: [] });

const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
const open = async (mode) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    const res = body.action === 'medCand' && body.op === 'ping' ? { ok: true, build: 'check 反映記録' } : fx.respond(body);
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, fx.storage);
  /* 共通 DB の偽物。mode='none' は口がまだ無い答え（PGRST202） */
  await ctx.addInitScript(({ rows, mode }) => {
    window.__rpc = [];
    const client = { rpc: (name, args) => {
      window.__rpc.push({ name, args });
      if (mode === 'none') return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'x' } });
      if (name === 'yakujo_mac_list') {
        /* 答えは呼ばれた時の写し（知らせた Mac は後の一覧にだけ入る） */
        const ans = { data: { ok: true, rows: rows.slice() }, error: null };
        /* slow: 一覧の答えを手で放すまで止める（遅れて届いた答えを捨てるかを確かめる） */
        if (mode === 'slow') return new Promise((ok) => { (window.__hold = window.__hold || []).push(() => ok(ans)); });
        return Promise.resolve(ans);
      }
      if (name === 'yakujo_mac_note') {
        if (mode === 'full') return Promise.resolve({ data: { ok: false, error: 'full' }, error: null });
        if (mode === 'deny') return Promise.resolve({ data: null, error: { code: '42501', message: 'not allowed' } });
        rows.push({ mac: args.p_mac, name: args.p_name, ver: args.p_ver, last_run_at: args.p_run_at });
        return Promise.resolve({ data: { ok: true }, error: null });
      }
      return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'x' } });
    } };
    const STATUS = { OK: 'ok', NO: 'no' };
    window.SUAuth = { STATUS, client: () => client, check: () => Promise.resolve({ status: 'ok', role: 'admin', email: 'kakuu@example.invalid' }) };
  }, { rows: ROWS, mode });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  await p.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
  await p.waitForFunction(() => Array.isArray(window.roster) && window.roster.length >= 6, null, { timeout: 20000 });
  await p.evaluate(() => window.yjOpen_());
  await p.waitForSelector('#mYakujo.on', { timeout: 5000 });
  return { ctx, p, errors };
};
const lines = (p) => p.evaluate(() => Array.from(document.querySelectorAll('#yjMacs div')).map((d) => ({ t: d.textContent, warn: d.classList.contains('yj-warn') })));
const waitText = (p, re) => p.waitForFunction((src) => new RegExp(src).test(document.getElementById('yjMacs').textContent), re.source, { timeout: 5000 }).then(() => true, () => false);

try {
  console.log('\n— 1. 開いた時の一覧 —');
  let o = await open('ok');
  t('1-1 一覧が出る', await waitText(o.p, /架空の Mac 2/));
  let ls = await lines(o.p);
  t('1-2 見出し＋2台を新しい順', ls.length === 3 && /最後に読んだ時刻/.test(ls[0].t) && /^架空の Mac 2（bbbbbbbb）/.test(ls[1].t) && /^⚠ 架空の Mac 1（aaaaaaaa）/.test(ls[2].t), ls);
  t('1-3 14日を過ぎた行だけ注意の色', !ls[1].warn && ls[2].warn, ls);
  /* ほかの部品（見直しの札など）も同じ偽物を呼ぶので、この欄の口だけを見る */
  const opened = (await o.p.evaluate(() => window.__rpc.map((r) => r.name))).filter((n) => /^yakujo_mac_/.test(n));
  t('1-4 開いた時は一覧を読むだけ（知らせない）', opened.join() === 'yakujo_mac_list', opened);

  console.log('\n— 2. 印のある結果のファイルを開く —');
  await o.p.evaluate((txt) => { window.__rpc.length = 0; window.yjLoadText_(txt); }, result({ name: '薬情よみとり', version: '1.4', mac: { id: 'cccccccccccccccc', name: '架空の Mac 3' } }));
  await o.p.waitForFunction(() => window.__rpc.filter((r) => /^yakujo_mac_/.test(r.name)).length >= 2, null, { timeout: 5000 }).catch(() => {});
  const calls = (await o.p.evaluate(() => window.__rpc)).filter((c) => /^yakujo_mac_/.test(c.name));
  const note = calls.find((c) => c.name === 'yakujo_mac_note');
  t('2-1 知らせてから一覧を読み直す', calls.map((c) => c.name).join() === 'yakujo_mac_note,yakujo_mac_list', calls.map((c) => c.name));
  t('2-2 送るのは印・呼び名・版・時刻の4つだけ', note && Object.keys(note.args).sort().join() === 'p_mac,p_name,p_run_at,p_ver' &&
    note.args.p_mac === 'cccccccccccccccc' && note.args.p_name === '架空の Mac 3' && note.args.p_ver === '1.4' && /Z$/.test(note.args.p_run_at), note);
  t('2-3 送る中身に氏名・ファイル名が入らない', note && !/架空 太郎|架空\.jpg/.test(JSON.stringify(note.args)));
  t('2-4 取り込みは振り分けへ進む', await o.p.evaluate(() => window.yjSt && window.yjSt.phase === 'assign'));
  t('2-5 画面のエラー 0', o.errors.length === 0, o.errors);

  console.log('\n— 3. 印の無い前の版 —');
  await o.p.evaluate(() => { window.yjSt.phase = 'open'; });
  await o.p.evaluate((txt) => { window.__rpc.length = 0; window.yjLoadText_(txt); }, result({ name: '薬情よみとり', version: '1.3' }));
  await o.p.waitForTimeout(300);
  t('3-1 何も送らない', (await o.p.evaluate(() => window.__rpc.filter((r) => r.name === 'yakujo_mac_note').length)) === 0);
  t('3-2 振り分けへ進む', await o.p.evaluate(() => window.yjSt && window.yjSt.phase === 'assign'));

  console.log('\n— 5. 現場の端末へ切り替わったら消す —');
  await o.p.evaluate(() => window.yjPurge_());
  t('5-1 欄が空', (await o.p.evaluate(() => document.getElementById('yjMacs').textContent)) === '');
  await o.ctx.close();

  console.log('\n— 4. 共通 DB に口がまだ無い —');
  o = await open('none');
  t('4-1 「まだ使えません」と出る', await waitText(o.p, /まだ使えません/));
  await o.p.evaluate((txt) => window.yjLoadText_(txt), result({ name: '薬情よみとり', version: '1.4', mac: { id: 'cccccccccccccccc', name: '架空の Mac 3' } }));
  await o.p.waitForTimeout(300);
  t('4-2 取り込みは振り分けへ進む', await o.p.evaluate(() => window.yjSt && window.yjSt.phase === 'assign'));
  t('4-3 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();

  console.log('\n— 6. 知らせを断られた時は理由を出し、一覧は読む —');
  for (const [mode, re] of [['full', /20台まで/], ['deny', /記録できませんでした/]]) {
    o = await open(mode);
    await waitText(o.p, /架空の Mac 2/);
    await o.p.evaluate((txt) => { window.__rpc.length = 0; window.yjLoadText_(txt); }, result({ name: '薬情よみとり', version: '1.4', mac: { id: 'cccccccccccccccc', name: '架空の Mac 3' } }));
    t('6-' + mode + ' 断った理由を ⚠ の行で出し、一覧も出す', await waitText(o.p, re) && (await lines(o.p)).some((l) => /架空の Mac 2/.test(l.t)) && (await lines(o.p)).some((l) => l.warn && re.test(l.t)), await lines(o.p));
    t('6-' + mode + ' 一覧は読み直す', (await o.p.evaluate(() => window.__rpc.map((r) => r.name))).includes('yakujo_mac_list'));
    await o.ctx.close();
  }

  console.log('\n— 7. 遅れて届いた答えは描かない —');
  o = await open('slow');
  await o.p.waitForFunction(() => (window.__hold || []).length >= 1, null, { timeout: 5000 });
  /* 現場の端末へ切り替わった（読み込み直しの前に用途の世代が進み、窓の中身を捨てる）後に答えが届く */
  await o.p.evaluate(() => { devGen++; window.yjPurge_(); });
  await o.p.evaluate(() => { window.__hold.splice(0).forEach((f) => f()); });
  await o.p.waitForTimeout(300);
  t('7-1 用途が変わった後の答えでは欄を描かない', (await o.p.evaluate(() => document.getElementById('yjMacs').textContent)) === '');
  await o.ctx.close();
  o = await open('slow');
  await o.p.waitForFunction(() => (window.__hold || []).length >= 1, null, { timeout: 5000 });
  await o.p.evaluate((txt) => window.yjLoadText_(txt), result({ name: '薬情よみとり', version: '1.4', mac: { id: 'cccccccccccccccc', name: '架空の Mac 3' } }));
  await o.p.waitForFunction(() => (window.__hold || []).length >= 2, null, { timeout: 5000 });
  /* 後から出した方（知らせた後の一覧）を先に放し、開いた時の古い一覧を後に放す */
  await o.p.evaluate(() => { const h = window.__hold; h[1](); });
  t('7-2a 知らせた後の一覧に、知らせた Mac が出る', await waitText(o.p, /架空の Mac 3/));
  await o.p.evaluate(() => { window.__mark = document.getElementById('yjMacs').textContent; window.__hold[0](); });
  await o.p.waitForTimeout(300);
  t('7-2 同じ窓の中で、先に出した古い答え（知らせた Mac の無い一覧）が後の答えを上書きしない', await o.p.evaluate(() => document.getElementById('yjMacs').textContent === window.__mark && /架空の Mac 3/.test(window.__mark)));
  t('7-3 端末（localStorage・sessionStorage）に Mac の印・呼び名を残さない', await o.p.evaluate(() => {
    const all = [];
    for (const st of [localStorage, sessionStorage]) for (let i = 0; i < st.length; i++) { const k = st.key(i); all.push(k + '=' + st.getItem(k)); }
    return !all.some((x) => /cccccccccccccccc|bbbbbbbbbbbbbbbb|架空の Mac/.test(x));
  }));
  t('7-4 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
} finally {
  await browser.close();
  srv.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
