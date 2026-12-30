/* check/kintai_clock_e2e.mjs — 出勤・退勤の打刻（kintai-clock.html・タブレット）の通し試験（2026-11-27 新設）
 *
 *   node check/kintai_clock_e2e.mjs [--shots <保存先>] [--old-css]
 *
 * 本物の Chromium で開き、Supabase への通信は全部横取りする（ログインは check/fixtures/kintai.mjs・打刻の関数 kintai_clock_* はこの中の偽物）。
 * iPad 横（1024×768）と iPhone（390×844）で確かめること:
 *   A. 番号で打刻 → 名前を確かめる画面: 覆いの見た目（su-app-gate.css）が読み込まれた状態で、「出勤」「退勤」「番号を入れ直す」が見えて押せる。
 *      どのボタンも画面の半分より大きくない。勧めるボタン（sug）に印の枠の影がある
 *      （2026-11-27: 覆いの裸の .sug が勧めるボタンに当たり、全画面のボタンになって押した方と違う打刻になっていた）
 *   B. 出勤していない人: 「出勤」で出勤を送る・「退勤」で退勤を送る。出勤中の人: 勧めは退勤・「出勤」を押すと「もう一度出勤を記録しますか」の確かめ（送らない）
 *   C. 氏名を選ぶ流れ（名前 → パスコード → 出勤）・番号が違う時・パスコードが違う時・通信できない時（控えて送信待ちの札）が今までどおり
 *   E. 検品の直し（2026-11-27）: 名前の行が1字だけ折れない・氏名の札が名前の途中で折れない・番号で打刻のボタン 280×48 以上・「やめる」はほかのボタンと 16px 以上・完了の画面の字 15px 以上と差 4.5:1 以上（iPad 横・iPhone・暗い表示）
 *   D. 覆い（ログインしていない時の SUAppGate の覆い）は全画面を覆い、下の画面を押せない。打刻の画面と勤怠管理の画面で、
 *      覆いの絵が直す前の決まり（.sug）と同じ（覆いの見え方が変わっていない）
 *   G. 氏名の並び（2026-12-23 本人指示）: いつもは入職順（左から右・上から下）。「五十音順」で あ行・か行…に分ける（いない行は出さない・ふりがな無しは「その他」）。
 *      事業所の絞り込みは両方で効く・待受へ戻ると入職順・端末に残さない・順番の無い名簿では今までの名前順でボタンを出さない・36人が 1210×710・1194×700 で両方の並びとも送らずに入る
 *   J. 5分触らなければ画面を消す（2026-12-25 本人指示）: 4分50秒では消えない・触ると数え直す・5分で真っ黒の覆いになり Wake Lock を放す・押した1回は戻すだけ（出勤に当たらない）・
 *      送信待ちの打刻がある間は放さず、送り終えたら放す・本体が点いて戻った時は押さなくても戻る・キーは戻すだけ
 *   K. 打刻を捨てない（2026-12-26）: サーバーの不調でも控えて自動で送る・新しい版が出たら自分で読み込み直す・起動の時に通信できなくても自分で開く
 *   L. 休憩の打刻（設定 breakPunch・2026-12-26）: 設定が切の時は休憩のボタンを出さない・入の時は待受に出て、名前→パスコードで break_start／break_end を送る・
 *      休憩中に退勤を押すと確かめが出る・4つのボタンが見えて押せる・横にはみ出さない
 *   U. 本人の取り消し（2026-12-30・統合 0277）: 完了の画面と、その後1分の待受の「いまの打刻を取り消す」が見えて押せる・パスコード違いは入れ直せる・
 *      本人のパスコードで取り消せる・端末に残さない・口がまだ無い時は事務所へ案内して以後は出さない
 * --old-css: 直す前の覆いの決まり（裸の .sug）を出して回す。A が落ちることを確かめる時だけ使う。
 * ★架空データだけ（職員の名前は「見本 …」・本物の Supabase へは出ない）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, ensureDir } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const SHOTS = args.shots ? ensureDir(path.resolve(String(args.shots))) : null;
const OLD = !!args['old-css'];
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };

const FIXED = new Date('2026-01-14T09:00:00+09:00');
const at = (hm) => '2026-01-14T' + hm + ':00+09:00';
const STAFF = [['s1', '見本 一郎', 'facility'], ['s2', '見本 二美', 'facility'], ['s3', '見本 三太', 'visit'], ['s4', '見本 四子', 'day'], ['s5', '見本 甲乙丙丁戊己庚辛', 'facility']];   /* s5 は長い名前（全角10字＋空白・記号の漢字だけ） */
/* 31人の架空の名簿（「見本 …」の形・名の長さは1〜3字。1210×710・1194×700 の iPad 横で、氏名を選ぶ画面に送らずに入る決まり 83699af を確かめる） */
const GIVEN = ['甲', '甲一', '甲四己', '乙', '乙二', '乙五庚', '丙', '丙三', '丙六辛', '丁', '丁四', '丁七壬', '戊', '戊五', '戊八癸', '己', '己六', '己九甲', '庚', '庚七', '庚十乙', '辛', '辛八', '辛一丙', '壬九', '癸十', '甲二', '乙三', '壬二丁', '癸三戊', '甲四庚'];   /* 記号の漢字だけで作った架空の名（十干＋数の漢字・1〜3字）。実在の名前に当たらないように */
const STAFF31 = GIVEN.map((g, i) => ['m' + (i + 1), '見本 ' + g, ['facility', 'visit', 'day'][i % 3]]);
/* 36人の架空の名簿（順番つき）。入職順は配列と逆向き・五十音の行の人数は あ9 か4 さ4 た6 な4 は4 ま3 ら1 その他1（や・わ は無し） */
const ROW_N = [9, 4, 4, 6, 4, 4, 3, 0, 1, 0], ROW_OF = ROW_N.flatMap((n, i) => Array(n).fill(i)).concat([null]);
const STAFF36 = GIVEN.concat(['甲五', '乙六', '丙七', '丁八', '戊九']).map((g, i) => ['m' + (i + 1), '見本 ' + g, ['facility', 'visit', 'day'][i % 3], 36 - i, i + 1, ROW_OF[i]]);
const CODES = { '1234': 's1', '2345': 's2', '5678': 's5' };   /* s2 は今日 08:58 に出勤済み（勤務中） */
/* 誕生日の4桁（統合 0255）の場面の架空の番号: 一郎と二美は同じ誕生日（0405）・三太は職員マスタに誕生日が無く今までの番号（0103）・四子は 1130 */
const BD = { s1: ['0405', true], s2: ['0405', true], s3: ['0103', false], s4: ['1130', true], s5: ['ab12cd', false] };
const RECENT = [['in', '見本 二美', '08:58'], ['in', '見本 三太', '08:51'], ['out', '見本 四子', '08:30']];
/* 直した覆いの決まり（:where(#su-app-gate).sug）を、直す前の形（裸の .sug）へ戻したもの。覆いの絵の見比べと --old-css に使う */
const CSS_NEW = fs.readFileSync(path.join(ROOT, 'su-app-gate.css'), 'utf8');
const CSS_OLD = CSS_NEW.replace(/:where\(#su-app-gate\)\.sug(?![-\w])/g, '.sug');
if (CSS_OLD === CSS_NEW) throw new Error('覆いの決まりの書き方が変わったため、直す前の形を作れません（この試験を直してください）');

const srv = await startServer(ROOT);
const browser = await chromium.launch();

async function open(vp, o = {}) {
  const st = { punches: [], checks: [] };
  const ctx = await browser.newContext({ viewport: vp, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', hasTouch: vp.width < 900, colorScheme: o.dark ? 'dark' : 'light' });
  const storage = Object.assign({}, FX.storage);
  if (o.noLogin) delete storage['sb-jhbernqawjrzqwrmqrih-auth-token'];
  await ctx.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); }, storage);
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  const css = o.oldCss || OLD ? CSS_OLD : CSS_NEW;
  await ctx.route(/\/su-app-gate\.css(\?.*)?$/, (route) => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: css }));
  await ctx.route(/\/rest\/v1\/rpc\/kintai_clock_[a-z]+$/, (route) => {
    const req = route.request(), name = /kintai_clock_([a-z]+)$/.exec(req.url())[1];
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
    const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    const who = (sid) => { const s = STAFF.find((x) => x[0] === sid); return { name: s[1], state: sid === 's2' ? 'in' : null, last_at: sid === 's2' ? at('08:58') : null, ...(o.brk ? { on_break: sid === 's2' && !!st.onBreak } : {}) }; };
    if (st.down5 && (name === 'check' || name === 'punch' || name === 'lookup')) { if (name === 'punch') st.punches.push(p); return route.fulfill({ status: 503, contentType: 'application/json', headers: cors, body: JSON.stringify({ code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.', details: null, hint: null }) }); }
    if (name === 'roster') return json({ ok: true, ...(o.brk ? { break_punch: true } : {}), staff: (o.roster || STAFF).map(([id, nm, off, hire, kana, row]) => Object.assign({ id, name: nm, office: off }, hire === undefined ? {} : { hire_order: hire, kana_order: kana, kana_row: row }, o.bd && BD[id] ? { bd: BD[id][1] } : {})) });
    if (o.bd) {
      /* 0255 の後のデータベースの答えのまね: 照合・記録は「選んだ人の番号か」・番号だけは当てはまる人が1人の時だけ */
      const hit = Object.keys(BD).filter((k) => BD[k][0] === String(p.p_code).toLowerCase());
      if (name === 'check') { st.checks.push(p); return json(hit.includes(p.p_staff_id) ? { ok: true, staff: who(p.p_staff_id) } : { ok: false, error: 'notfound' }); }
      if (name === 'lookup' && st.down) return route.abort('internetdisconnected');
      if (name === 'lookup') return json(hit.length === 1 ? { ok: true, staff: who(hit[0]) } : { ok: false, error: hit.length ? 'many' : 'notfound' });
      if (name === 'punch') {
        st.punches.push(p);
        if (st.offline) return route.abort('internetdisconnected');
        if (p.p_staff_id && !hit.includes(p.p_staff_id)) return json({ ok: false, error: 'mismatch' });
        if (!p.p_staff_id && hit.length !== 1) return json({ ok: false, error: hit.length ? 'many' : 'notfound' });
        const sid = p.p_staff_id || hit[0];
        return json({ ok: true, name: STAFF.find((x) => x[0] === sid)[1], at: FIXED.toISOString(), dup: false });
      }
    }
    if (name === 'check') { st.checks.push(p); return json(CODES[p.p_code] === p.p_staff_id ? { ok: true, staff: who(p.p_staff_id) } : { ok: false, error: 'notfound' }); }
    if (name === 'lookup') return json(CODES[p.p_code] ? { ok: true, staff: who(CODES[p.p_code]) } : { ok: false, error: 'notfound' });
    if (name === 'punch') {
      st.punches.push(p);
      if (o.offline) return route.abort('internetdisconnected');
      const sid = CODES[p.p_code];
      return json(sid ? { ok: true, name: STAFF.find((x) => x[0] === sid)[1], at: FIXED.toISOString(), dup: false } : { ok: false, error: 'notfound' });
    }
    if (name === 'recent') return json({ ok: true, items: RECENT.map(([k, n, tm]) => ({ kind: k, name: n, at: at(tm) })) });
    /* 本人の取り消し（統合 0277）のまね: 控えの番号で打刻を決め、その打刻のパスコードと合えば取り消す。o.noUndo は口がまだ無い時（0277 の前） */
    if (name === 'undo') {
      (st.undos = st.undos || []).push(p);
      if (o.noUndo) return route.fulfill({ status: 404, contentType: 'application/json', headers: cors, body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.kintai_clock_undo in the schema cache', details: null, hint: null }) });
      const hit = st.punches.find((x) => x.p_client_id === p.p_client_id);
      if (!hit) return json({ ok: false, error: 'notfound' });
      if (p.p_code !== hit.p_code) return json({ ok: false, error: 'mismatch' });
      return json({ ok: true, kind: hit.p_kind, at: FIXED.toISOString(), dup: false });
    }
    return json({ ok: false, error: 'format' });
  });
  if (o.kinds) await ctx.route(/\/rest\/v1\/rpc\/kintai_pass_kinds_get$/, async (route) => {
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    const [code, body, ms] = o.kinds(st.kinds = (st.kinds || 0) + 1);
    if (ms) await new Promise((r) => setTimeout(r, ms));
    return route.fulfill({ status: code, contentType: 'application/json', headers: h, body: JSON.stringify(body) })['catch'](() => {});
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
  /* 時刻は 2026-01-14 09:00 から進める（二度押しの止めが時刻の差を見るため） */
  await page.clock.install({ time: FIXED }); await page.clock.resume();
  page.on('dialog', (d) => d.accept());
  await page.goto(srv.url + '/' + (o.page || 'kintai-clock.html'));
  if (!o.noLogin && !o.page) { await page.waitForSelector('#k-body:not([hidden])', { timeout: 15000 }); await page.waitForTimeout(800); }
  return { ctx, page, st, errors };
}
/* 指で押すのと同じく、ボタンの真ん中の位置を押す（重なった別の物があれば、それが押される） */
const tap = async (page, sel) => { await page.clock.fastForward(900); await page.waitForTimeout(150);   /* 二度押しの止め（画面の時計で 0.4秒）は時計を送って外す。本物の待ちは描き終わりの分だけ */ const b = await page.$(sel); await b.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(100); const r = await b.boundingBox();   /* 真ん中へ送ってから押す（iPhone の幅では右下の「不具合を報告」が下の段に重なるため） */ await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await page.waitForTimeout(500); };
const keys = async (page, s) => { for (const c of s) { await page.click('#k-panel [data-k="' + c + '"]'); await page.waitForTimeout(60); } };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const byCode = async (page, code) => { await tap(page, '#k-panel [data-k="bycode"]'); await keys(page, code); await tap(page, '#k-panel [data-k="ok"]'); await page.waitForTimeout(500); };
/* 名前を確かめる画面のボタンを測る: 見えている・真ん中の位置で押されるのがそのボタン自身・画面の半分より小さい・勧めるボタンに影 */
const measureWho = (page) => page.evaluate(() => {
  const W = window.innerWidth, H = window.innerHeight;
  const pick = (sel) => {
    const b = document.querySelector(sel); if (!b) return null;
    const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(Math.min(W - 1, Math.max(0, cx)), Math.min(H - 1, Math.max(0, cy)));
    return { text: b.textContent.trim(), vis: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < H, self: !!hit && (hit === b || b.contains(hit)), half: r.width * r.height < W * H / 2, sug: b.classList.contains('sug'), shadow: getComputedStyle(b).boxShadow };
  };
  return { css: !!document.querySelector('link[data-su-app-gate]'), inBtn: pick('#k-panel [data-p="in"]'), outBtn: pick('#k-panel [data-p="out"]'), back: pick('#k-panel [data-k="back"]') };
});
const okBtn = (x) => !!x && x.vis && x.self && x.half;

try {
  for (const [vn, vp] of [['iPad 横', { width: 1024, height: 768 }], ['iPhone', { width: 390, height: 844 }]]) {
    console.log('\n— A・B. 番号で打刻（' + vn + '） —');
    /* 出勤していない人（s1）: 勧めは出勤 */
    let o = await open(vp);
    await byCode(o.page, '1234');
    await o.page.waitForSelector('#k-panel [data-p="in"]', { timeout: 10000 });
    let w = await measureWho(o.page);
    t('A ' + vn + ': 覆いの見た目（su-app-gate.css）が読み込まれている', w.css);
    t('A ' + vn + ': 「出勤」「退勤」「番号を入れ直す」が見えて押せる（真ん中を押すとそのボタン）・どれも画面の半分より小さい', okBtn(w.inBtn) && okBtn(w.outBtn) && okBtn(w.back), w);
    t('A ' + vn + ': 勧めるボタン（出勤）に印の枠の影がある', !!w.inBtn && w.inBtn.sug && /rgba?\(/.test(w.inBtn.shadow) && !w.outBtn.sug, w.inBtn && w.inBtn.shadow);
    await shot(o.page, 'clock-who-' + vp.width);
    await tap(o.page, '#k-panel [data-p="in"]');
    await o.page.waitForTimeout(500);
    t('B ' + vn + ': 出勤していない人が「出勤」を押すと出勤を送る', o.st.punches.length === 1 && o.st.punches[0].p_kind === 'in' && o.st.punches[0].p_code === '1234', o.st.punches.map((x) => x.p_kind));
    await o.ctx.close();
    o = await open(vp);
    await byCode(o.page, '1234');
    await o.page.waitForSelector('#k-panel [data-p="out"]', { timeout: 10000 });
    await tap(o.page, '#k-panel [data-p="out"]');
    await o.page.waitForTimeout(500);
    t('B ' + vn + ': 出勤していない人が「退勤」を押すと退勤を送る', o.st.punches.length === 1 && o.st.punches[0].p_kind === 'out', o.st.punches.map((x) => x.p_kind));
    await o.ctx.close();
    /* 出勤中の人（s2）: 勧めは退勤。「出勤」を押すと確かめ */
    o = await open(vp);
    await byCode(o.page, '2345');
    await o.page.waitForSelector('#k-panel [data-p="in"]', { timeout: 10000 });
    w = await measureWho(o.page);
    t('A ' + vn + ': 出勤中の人も3つが見えて押せる・勧めは退勤（影）', okBtn(w.inBtn) && okBtn(w.outBtn) && okBtn(w.back) && w.outBtn.sug && /rgba?\(/.test(w.outBtn.shadow) && !w.inBtn.sug, w);
    await tap(o.page, '#k-panel [data-p="in"]');
    await o.page.waitForSelector('#k-panel .ask', { timeout: 5000 }).catch(() => {});
    const ask = await o.page.textContent('#k-panel').catch(() => '');
    t('B ' + vn + ': 出勤中の人が「出勤」を押すと「もう一度出勤を記録しますか」の確かめ（まだ送らない）', /もう出勤しています（08:58 に出勤）。もう一度出勤を記録しますか？/.test(ask) && o.st.punches.length === 0, [ask.slice(0, 80), o.st.punches.map((x) => x.p_kind)]);
    await shot(o.page, 'clock-ask-' + vp.width);
    t('A・B ' + vn + ': 画面の例外 0', o.errors.length === 0, o.errors);
    await o.ctx.close();

    console.log('\n— C. 今までの動き（' + vn + '） —');
    o = await open(vp);
    await tap(o.page, '[data-g="in"]');
    await o.page.waitForSelector('#k-panel [data-sid="s1"]', { timeout: 10000 });
    await tap(o.page, '#k-panel [data-sid="s1"]');
    await keys(o.page, '9999'); await tap(o.page, '#k-panel [data-k="ok"]');
    await o.page.waitForFunction(() => /パスコードが違います/.test(document.getElementById('k-panel').textContent), null, { timeout: 5000 }).catch(() => {});
    t('C ' + vn + ': 氏名を選ぶ流れ: パスコードが違うと「パスコードが違います」・送らない', /パスコードが違います。もう一度入れてください（あと 2 回）/.test(await o.page.textContent('#k-panel')) && o.st.punches.length === 0);
    await o.page.waitForTimeout(1000);   /* 打ち直しは、知らせを出し直した直後の二度押しの止めが外れてから */
    await keys(o.page, '1234'); await tap(o.page, '#k-panel [data-k="ok"]');
    await o.page.waitForSelector('#k-panel .done', { timeout: 10000 }).catch(() => {});
    const doneTxt = await o.page.textContent('#k-panel').catch(() => '');
    t('C ' + vn + ': 氏名を選ぶ流れ: 名前 → パスコードで出勤を送り、完了の画面に名前と「出勤」', o.st.punches.length === 1 && o.st.punches[0].p_kind === 'in' && /見本 一郎 さん/.test(await o.page.textContent('#k-panel .done')) && /出勤/.test(await o.page.textContent('#k-panel .done')), [doneTxt.slice(0, 120), o.st.punches.length, o.st.checks.length]);
    await o.ctx.close();
    o = await open(vp);
    await byCode(o.page, '0000');
    t('C ' + vn + ': 番号が違うと「その番号は見つかりませんでした」・送らない', /その番号は見つかりませんでした/.test(await o.page.textContent('#k-panel')) && o.st.punches.length === 0);
    await o.ctx.close();
    o = await open(vp, { offline: true });
    await byCode(o.page, '1234');
    await o.page.waitForSelector('#k-panel [data-p="in"]', { timeout: 10000 });
    await tap(o.page, '#k-panel [data-p="in"]');
    await o.page.waitForFunction(() => /出勤を控えました/.test(document.getElementById('k-panel').textContent), null, { timeout: 15000 }).catch(() => {});
    const q = await o.page.evaluate(() => { try { return JSON.parse(localStorage.getItem('kintai_clock_queue') || '[]').length; } catch (e) { return -1; } });
    t('C ' + vn + ': 通信できない時は控えて「出勤を控えました」・送信待ちの札', /出勤を控えました/.test(await o.page.textContent('#k-panel')) && /送信待ちの打刻 1 件/.test(await o.page.textContent('#k-foot')), q);
    await o.ctx.close();
  }

  /* ── E. 検品の指摘の直し（2026-11-27）: 名前の折れ方・番号で打刻のボタン・やめるの間・完了の画面の字 ── */
  /* 文字を1つずつ測って、見た目の行に分ける（折れた所が分かる） */
  const linesOf = (page, sel) => page.evaluate((q) => Array.from(document.querySelectorAll(q)).filter((e) => e.getClientRects().length).map((e) => {
    const out = []; let cur = '', top = null;
    const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      for (let i = 0; i < n.textContent.length; i++) {
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const b = r.getClientRects()[0]; if (!b || !b.width) { cur += n.textContent[i]; continue; }
        if (top !== null && Math.abs(b.top - top) > b.height / 2) { out.push(cur); cur = ''; }
        if (top === null || Math.abs(b.top - top) > b.height / 2) top = b.top;
        cur += n.textContent[i];
      }
    }
    out.push(cur); return out.map((x) => x.trim()).filter(Boolean);
  }), sel);
  const lastOk = (ls) => ls.length === 1 || ls[ls.length - 1].replace(/\s/g, '').length >= 2;
  for (const [vn, vp, dark] of [['iPad 横', { width: 1024, height: 768 }, false], ['iPhone', { width: 390, height: 844 }, false], ['iPad 横・暗い表示', { width: 1024, height: 768 }, true]]) {
    console.log('\n— E. 検品の直し（' + vn + '） —');
    let o = await open(vp, { dark });
    const hc = await o.page.evaluate(() => { const r = document.querySelector('#k-panel [data-k="bycode"]').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
    t('E ' + vn + ': 「名前が出ない時は 番号で打刻」は幅 280px 以上・高さ 48px 以上', hc.w >= 280 && hc.h >= 48, hc);
    await tap(o.page, '[data-g="in"]');
    await o.page.waitForSelector('#k-panel [data-sid="s5"]', { timeout: 10000 });
    const names = await linesOf(o.page, '#k-panel .nm');
    /* 名前の途中で折れない＝折れた所の前後をつなぐと空白（姓と名の間）だけ。ただし、札の中身の幅より広い1語（例 8字の名）は、どう並べても1行に入らないので途中で折れてよい
       （2026-11-27 審査役の指摘で iPad 横の列は6列のまま＝31人が1画面の決まり。札の幅は変えない） */
    const nmInfo = await o.page.evaluate(() => Array.from(document.querySelectorAll('#k-panel .nm')).map((e) => {
      const cs = getComputedStyle(e), inner = e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const probe = document.createElement('span'); probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + cs.font; document.body.appendChild(probe);
      const wide = e.textContent.trim().split(/\s+/).some((w) => { probe.textContent = w; return probe.getBoundingClientRect().width > inner + 0.5; });
      probe.remove(); return { full: e.textContent, wide };
    }));
    const midBreak = names.map((ls, i) => ({ ls, full: nmInfo[i].full, wide: nmInfo[i].wide })).filter((x) => !x.wide && x.ls.length > 1 && x.ls.join(' ') !== x.full.replace(/\s+/g, ' ').trim());
    t('E ' + vn + ': 氏名を選ぶ札は、名前の途中で折れない（折れるのは姓と名の間の空白だけ・札の中身より広い1語だけは除く）', names.length === 5 && midBreak.length === 0, { names, midBreak, wide: nmInfo.filter((x) => x.wide).map((x) => x.full) });
    await tap(o.page, '#k-panel [data-sid="s5"]');
    await o.page.waitForSelector('#k-panel .who', { timeout: 10000 });
    const pw = await linesOf(o.page, '#k-panel .who');
    t('E ' + vn + ': パスコードの画面の名前の行（長い名前）は1行か、2行でも最後の行が2字以上', pw.length === 1 && lastOk(pw[0]), pw);
    const gap = await o.page.evaluate(() => {
      const bk = document.querySelector('#k-panel [data-k="home"]').getBoundingClientRect();
      const others = Array.from(document.querySelectorAll('#k-panel button, #k-kinds button')).filter((b) => b.getAttribute('data-k') !== 'home' && b.getClientRects().length).map((b) => b.getBoundingClientRect());
      const d = (a, b) => Math.max(0, Math.max(a.left - b.right, b.left - a.right), Math.max(a.top - b.bottom, b.top - a.bottom));
      return Math.round(Math.min(...others.map((r) => d(bk, r))));
    });
    t('E ' + vn + ': パスコードの画面の「やめる」は、ほかのボタンと 16px 以上離れている', gap >= 16, gap);
    await o.ctx.close();
    /* 番号の流れの名前の画面（長い名前） */
    o = await open(vp, { dark });
    await byCode(o.page, '5678');
    await o.page.waitForSelector('#k-panel [data-p="in"]', { timeout: 10000 });
    const ww = await linesOf(o.page, '#k-panel .who');
    t('E ' + vn + ': 名前を確かめる画面の名前の行（長い名前）は1行か、2行でも最後の行が2字以上', ww.length === 1 && lastOk(ww[0]), ww);
    await o.ctx.close();
    /* 完了の画面の「画面を押すと、すぐ次の人へ」 */
    o = await open(vp, { dark });
    await byCode(o.page, '1234');
    await o.page.waitForSelector('#k-panel [data-p="in"]', { timeout: 10000 });
    await tap(o.page, '#k-panel [data-p="in"]');
    await o.page.waitForSelector('#k-panel .d-tap', { timeout: 10000 });
    const dt = await o.page.evaluate(() => {
      const e = document.querySelector('#k-panel .d-tap'), cs = getComputedStyle(e);
      const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const L = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      let bgEl = e, bg = 'rgba(0, 0, 0, 0)'; while (bgEl && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
      const a = L(rgb(cs.color)), b = L(rgb(bg)), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return { fs: parseFloat(cs.fontSize), ratio: Math.round(ratio * 10) / 10, opacity: cs.opacity };
    });
    t('E ' + vn + ': 打刻した直後の「画面を押すと、すぐ次の人へ」は 15px 以上・地との差 4.5:1 以上', dt.fs >= 15 && dt.ratio >= 4.5 && +dt.opacity === 1, dt);
    t('E ' + vn + ': 画面の例外 0', o.errors.length === 0, o.errors);
    await o.ctx.close();
  }

  /* ── F. 31人が送らずに1画面（83699af の決まり・審査役の指摘 2026-11-27）: 氏名を選ぶ画面は6列のまま ── */
  for (const vp of [{ width: 1210, height: 710 }, { width: 1194, height: 700 }]) {
    const o = await open(vp, { roster: STAFF31 });
    await tap(o.page, '[data-g="in"]');
    await o.page.waitForSelector('#k-panel [data-sid="m31"]', { timeout: 10000 });
    const f = await o.page.evaluate(() => {
      const nm = Array.from(document.querySelectorAll('#k-panel .nm')), last = nm.reduce((m, e) => Math.max(m, e.getBoundingClientRect().bottom), 0);
      const cols = new Set(nm.map((e) => Math.round(e.getBoundingClientRect().left))).size;
      return { n: nm.length, cols, lastBottom: Math.round(last), vh: window.innerHeight, scroll: document.documentElement.scrollHeight - window.innerHeight, maxH: Math.round(Math.max(...nm.map((e) => e.getBoundingClientRect().height))) };
    });
    t('F ' + vp.width + '×' + vp.height + ': 氏名を選ぶ画面の31人が送らずに1画面に入る（6列・いちばん下の札の下端が画面の高さ以内・札は2行の高さのまま）', f.n === 31 && f.cols === 6 && f.lastBottom <= f.vh && f.maxH <= 58, f);
    const ls = await linesOf(o.page, '#k-panel .nm');
    const txt = await o.page.evaluate(() => Array.from(document.querySelectorAll('#k-panel .nm')).map((e) => e.textContent));
    const bad = ls.map((l, i) => ({ l, full: txt[i] })).filter((x) => x.l.length > 2 || (x.l.length > 1 && x.l.join(' ') !== x.full.replace(/\s+/g, ' ').trim()));
    t('F ' + vp.width + '×' + vp.height + ': 名（1〜3字）は途中で折れない（2行までで、折れるのは姓と名の間の空白だけ）', bad.length === 0, bad.slice(0, 5));
    await shot(o.page, 'clock-pick31-' + vp.width);
    await o.ctx.close();
  }

  console.log('\n— G. 氏名の並び（入職順・五十音順） —');
  /* 目で読む順（上の段から・同じ段は左から）に並べた札の id */
  const seen = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#k-panel .nm')).map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.sid, x: Math.round(r.left), y: Math.round(r.top) }; }).sort((a, b) => (Math.abs(a.y - b.y) > 3 ? a.y - b.y : a.x - b.x)).map((e) => e.id));
  const groups = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#k-panel .kr')).map((g) => ({ h: document.getElementById(g.getAttribute('aria-labelledby')).textContent, ids: Array.from(g.querySelectorAll('.nm')).map((e) => e.dataset.sid) })));
  const box = (page) => page.evaluate(() => { const q = (s) => Array.from(document.querySelectorAll('#k-panel ' + s)).map((e) => e.getBoundingClientRect()), nm = q('.nm'), so = q('.so'), top = q('.off').concat(so, q('.pk-no'));
    return { n: nm.length, last: Math.round(Math.max(...nm.map((r) => r.bottom))), vh: innerHeight, over: document.documentElement.scrollWidth - innerWidth, minH: Math.round(Math.min(...nm.concat(top).map((r) => r.height))), right: Math.round(Math.max(...nm.concat(top).map((r) => r.right))), vw: innerWidth,
      cut: Array.from(document.querySelectorAll('#k-panel .nm,#k-panel .so,#k-panel .kr-h')).filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).length }; });
  const on = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#k-panel .so')).map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join(' '));
  const byHire = (l) => l.slice().sort((a, b) => a[3] - b[3]).map((x) => x[0]);
  await Promise.all([[1210, 710], [1194, 700], [1024, 768], [820, 1180], [390, 844], [1194, 700, 1]].map(async ([width, height, dark]) => {
    const vn = width + '×' + height + (dark ? '（暗い表示）' : '');
    const o = await open({ width, height }, { roster: STAFF36, dark });
    await tap(o.page, '[data-g="in"]'); await o.page.waitForSelector('#k-panel .srt');
    let b = await box(o.page), ids = await seen(o.page);
    t('G ' + vn + ': 開いた時は入職順（左から右・上から下）で、「入職順」が選ばれている', JSON.stringify(ids) === JSON.stringify(byHire(STAFF36)) && await on(o.page) === '入職順:true 五十音順:false', ids);
    const ok = (x) => x.n === 36 && x.over <= 0 && x.right <= x.vw && x.minH >= 44 && x.cut === 0 && (width < 1100 || x.last <= x.vh);
    t('G ' + vn + ': 入職順: 横はみ出し・文字切れ 0・押す所 44px 以上' + (width >= 1100 ? '・36人が送らずに1画面' : ''), ok(b), b);
    await shot(o.page, 'clock-hire-' + width + (dark ? 'd' : ''));
    await tap(o.page, '#k-panel [data-s="kana"]');
    const g = await groups(o.page); b = await box(o.page);
    t('G ' + vn + ': 五十音順は行ごとに分かれ、行の中も五十音順（いない行は出さない・最後は「その他」）', g.map((x) => x.h + x.ids.length).join(' ') === 'あ行9 か行4 さ行4 た行6 な行4 は行4 ま行3 ら行1 その他1' && g.flatMap((x) => x.ids).join() === STAFF36.map((x) => x[0]).join() && await on(o.page) === '入職順:false 五十音順:true', g);
    t('G ' + vn + ': 五十音順: 横はみ出し・文字切れ 0・押す所 44px 以上' + (width >= 1100 ? '・36人が送らずに1画面' : ''), ok(b), b);
    t('G ' + vn + ': 切り替えた後も、押したボタンに焦点が残る', await o.page.evaluate(() => document.activeElement && document.activeElement.dataset.s) === 'kana');
    await shot(o.page, 'clock-kana-' + width + (dark ? 'd' : ''));
    await tap(o.page, '#k-panel [data-o="visit"]');
    const gv = await groups(o.page), want = STAFF36.filter((x) => x[2] === 'visit');
    t('G ' + vn + ': 五十音順のまま事業所で絞れる', gv.flatMap((x) => x.ids).join() === want.map((x) => x[0]).join() && gv.every((x) => x.ids.length > 0), gv);
    await tap(o.page, '#k-panel [data-s="hire"]');
    t('G ' + vn + ': 絞ったまま入職順へ戻せる', (await seen(o.page)).join() === byHire(want).join());
    await tap(o.page, '#k-panel [data-s="kana"]'); await tap(o.page, '#k-panel [data-k="home"]'); await tap(o.page, '[data-g="out"]'); await o.page.waitForSelector('#k-panel .srt');
    t('G ' + vn + ': 待受へ戻って開き直すと入職順', await on(o.page) === '入職順:true 五十音順:false' && !(await o.page.$('#k-panel .kr')));
    t('G ' + vn + ': 並びの選び方・名簿を端末に残さない・画面の例外 0', await o.page.evaluate(() => !/hire|kana|五十音|見本/.test(JSON.stringify(localStorage) + JSON.stringify(sessionStorage))) && o.errors.length === 0, o.errors);
    await o.ctx.close();
  }));
  {
    /* 五十音順で選んだ人が、そのまま打刻まで進む */
    const o = await open({ width: 1194, height: 700 }, { roster: STAFF.map((x, i) => x.concat([5 - i, i + 1, i])) });
    await tap(o.page, '[data-g="in"]'); await tap(o.page, '#k-panel [data-s="kana"]'); await tap(o.page, '#k-panel [data-sid="s1"]');
    await keys(o.page, '1234'); await tap(o.page, '#k-panel [data-k="ok"]'); await o.page.waitForTimeout(800);
    t('G: 五十音順で選んだ人の出勤が、その人の職員ID で記録される', o.st.checks.length === 1 && o.st.checks[0].p_staff_id === 's1' && o.st.punches.length === 1 && o.st.punches[0].p_kind === 'in', o.st);
    await o.ctx.close();
  }
  for (const [width, height] of [[1210, 710], [1194, 700]]) {
    /* 人が増えても、いちばん新しい人（入職順の最後）が画面の下に隠れない（反証レビュー 2026-12-23） */
    const o = await open({ width, height }, { roster: STAFF36.concat(['癸甲', '癸乙', '癸丙', '癸丁', '癸戊', '癸己庚'].map((g, i) => ['n' + i, '見本 ' + g, 'day', 37 + i, 37 + i, 9])) });
    await tap(o.page, '[data-g="in"]'); await o.page.waitForSelector('#k-panel .srt');
    const b = await box(o.page);
    t('G ' + width + '×' + height + ': 42人でも入職順は送らずに1画面に入る', b.n === 42 && b.last <= b.vh && b.cut === 0 && b.over <= 0, b);
    await o.ctx.close();
  }
  for (const [vn, roster] of [['順番の無い名簿（0251 の前）', STAFF36.map((x) => x.slice(0, 3))], ['1人だけ順番が崩れた名簿', STAFF36.map((x, i) => (i === 3 ? [x[0], x[1], x[2], 'x', null, 'z'] : x))]]) {
    const o = await open({ width: 1194, height: 700 }, { roster });
    await tap(o.page, '[data-g="in"]'); await o.page.waitForSelector('#k-panel .nm');
    const names = await o.page.evaluate(() => Array.from(document.querySelectorAll('#k-panel .nm')).map((e) => e.textContent));
    t('G ' + vn + ': 今までの名前順で全員を出し、並びのボタンを出さない', names.length === 36 && names.join() === names.slice().sort((a, b) => a.localeCompare(b, 'ja')).join() && !(await o.page.$('#k-panel .srt')) && o.errors.length === 0, names);
    await o.ctx.close();
  }

  console.log('\n— H. パスコード（はじめは誕生日の4桁・本人が決めた英数字・統合 0255・0256） —');
  const panel = (page) => page.evaluate(() => { const p = document.getElementById('k-panel'); return p.textContent.replace(/\s+/g, ' '); });
  /* 案内の文が枠に収まっているか・決定のボタンまで画面に入るか（送らずに押せるか） */
  const fit = (page) => page.evaluate(() => { const p = document.getElementById('k-panel'), ok = p.querySelector('.k-ok').getBoundingClientRect(), l = document.getElementById('k-lbl'), r = l.getBoundingClientRect();
    return { over: document.documentElement.scrollWidth - innerWidth, okBottom: Math.round(ok.bottom), vh: innerHeight, cut: l.scrollWidth > l.clientWidth + 1, lblH: Math.round(r.height), lh: Math.round(parseFloat(getComputedStyle(l).lineHeight) || 0) }; });
  /* 端末に残った物の全部の文字。端末の印（乱数32文字）と、ログインの確かめの控えの期限（ミリ秒の時刻）だけは、形が合う時に限り伏せる。
     乱数や時刻の数字の並びに、たまたま「0405」が入ると、残していないのに落ちる（2026-12-26 に1回落ちた分は、画面の例外 0 で落ちたのでこれとみている）。形が違う値・ほかの控えはそのまま見る */
  const kept = (page) => page.evaluate(() => {
    const all = [localStorage, sessionStorage].map((s) => Object.assign({}, s));
    if (/^[0-9a-f]{32}$/.test(all[0].su_device_key || '')) all[0].su_device_key = '（端末の印）';
    const ok = all[1].su_auth_ok_v1;
    if (ok) all[1].su_auth_ok_v1 = ok.replace(/"u":\d{13}(?=[,}])/, '"u":"（期限）"');
    return JSON.stringify(all);
  });
  await Promise.all([[1210, 710], [1194, 700], [820, 1180], [390, 844]].map(async ([width, height]) => {
    const vn = width + '×' + height, o = await open({ width, height }, { bd: true }), pg = o.page;
    await tap(pg, '[data-g="in"]'); await tap(pg, '#k-panel [data-sid="s1"]');
    let f = await fit(pg);
    const noBd = async () => !/誕生日|0405/.test(await panel(pg));
    t('H ' + vn + ': 名前を選ぶと「パスコードを入れてください」「4〜6桁の番号」と出て、誕生日の案内は出ない・横はみ出し 0・文字切れ 0' + (width > 1100 ? '・決定まで1画面に入る' : ''), /パスコードを入れてください/.test(await panel(pg)) && /4〜6桁の番号/.test(await panel(pg)) && await noBd() && f.over <= 0 && !f.cut && (width < 1100 || f.okBottom <= f.vh), f);
    await shot(pg, 'clock-pass-' + width);
    await tap(pg, '#k-panel [data-k="abc"]'); f = await fit(pg);
    const ab = await pg.evaluate(() => { const b = Array.from(document.querySelectorAll('#k-panel .keys button')).map((x) => x.getBoundingClientRect()); return { n: b.length, w: Math.floor(Math.min(...b.map((x) => x.width))), h: Math.floor(Math.min(...b.map((x) => x.height))) }; });
    t('H ' + vn + ': 「英字も入れる」で数字と A〜Z が並ぶ（38個・44px 以上・はみ出し 0' + (width > 1100 ? '・1画面に入る' : '') + '）', ab.n === 38 && ab.w >= 44 && ab.h >= 44 && f.over <= 0 && (width < 1100 || f.okBottom <= f.vh), { ab, f });
    await shot(pg, 'clock-abc-' + width);
    await tap(pg, '#k-panel [data-k="abc"]');
    await keys(pg, '0406'); await tap(pg, '#k-panel [data-k="ok"]'); f = await fit(pg);
    t('H ' + vn + ': 違うパスコードでは打刻できず、入れ直すよう案内する（誕生日とは言わない）', o.st.punches.length === 0 && o.st.checks.length === 1 && /パスコードが違います。もう一度入れてください（あと 2 回）/.test(await panel(pg)) && await noBd() && f.over <= 0 && (width < 1100 || f.okBottom <= f.vh), f);
    await shot(pg, 'clock-ng-' + width);
    await keys(pg, '0405'); await tap(pg, '#k-panel [data-k="ok"]'); await pg.waitForTimeout(600);
    t('H ' + vn + ': 同じ誕生日の人がいても、選んだ人（s1）の打刻として記録される', o.st.punches.length === 1 && o.st.punches[0].p_staff_id === 's1' && /見本 一郎/.test(await panel(pg)) && !/見本 二美/.test(await panel(pg)), o.st.punches);
    const keep = await kept(pg);
    t('H ' + vn + ': 記録の後、端末にパスコードが残らない・画面の例外 0', !/0405/.test(keep) && o.errors.length === 0, { errors: o.errors, keep: /0405/.test(keep) ? keep : '' });
    await o.ctx.close();
  }));
  {
    const o = await open({ width: 1194, height: 700 }, { bd: true }), pg = o.page;
    await tap(pg, '[data-g="out"]'); await tap(pg, '#k-panel [data-sid="s5"]'); await tap(pg, '#k-panel [data-k="abc"]');
    await keys(pg, 'AB12CD'); const dots = await pg.textContent('#k-code');
    await tap(pg, '#k-panel [data-k="ok"]'); await pg.waitForTimeout(600);
    t('H: 本人が決めた英字まじりの6文字で打刻できる・画面には●だけ・端末に残らない', dots === '●●●●●●' && o.st.punches.length === 1 && o.st.punches[0].p_staff_id === 's5' && o.st.punches[0].p_code === 'AB12CD' && await pg.evaluate(() => !/AB12CD/i.test(JSON.stringify(localStorage))), { dots, p: o.st.punches });
    o.st.punches.length = 0; await tap(pg, '#k-panel'); await pg.waitForSelector('main[data-v="home"]');
    await tap(pg, '[data-g="in"]'); await tap(pg, '#k-panel [data-sid="s1"]');
    t('H: 次の人の画面では、英字のボタンは閉じている', await pg.evaluate(() => document.querySelectorAll('#k-panel .keys button').length) === 12);
    await pg.keyboard.type('ab1'); t('H: キーボードの英字も入る', await pg.textContent('#k-code') === '●●●');
    await tap(pg, '#k-panel [data-k="home"]');
    await tap(pg, '#k-panel [data-k="bycode"]');
    let f = await fit(pg);
    t('H: 番号だけの打刻の画面にも誕生日の案内が出ない・決定まで1画面に入る', /打刻の番号を入れてください/.test(await panel(pg)) && /4〜6桁の番号/.test(await panel(pg)) && !/誕生日|0405/.test(await panel(pg)) && f.okBottom <= f.vh && f.over <= 0, f);
    await keys(pg, '0405'); await tap(pg, '#k-panel [data-k="ok"]'); await pg.waitForTimeout(500); f = await fit(pg);
    t('H: 番号だけの打刻で同じ誕生日の人が2人いる時は、名前を選ぶよう案内して記録しない', o.st.punches.length === 0 && /同じ番号の人が2人以上います。最初の画面へ戻り、名前を選んで打刻してください/.test(await panel(pg)) && f.over <= 0, f);
    await shot(pg, 'clock-bd-many');
    t('H: … その案内が出ていても決定まで1画面に入る', f.okBottom <= f.vh, f);
    await keys(pg, '1130'); await tap(pg, '#k-panel [data-k="ok"]'); await pg.waitForTimeout(500); await tap(pg, '#k-panel [data-p="in"]'); await pg.waitForTimeout(500);
    t('H: 番号だけの打刻でも、当てはまる人が1人なら記録される', o.st.punches.length === 1 && o.st.punches[0].p_code === '1130' && !o.st.punches[0].p_staff_id && /見本 四子/.test(await panel(pg)), o.st.punches);
    await o.ctx.close();
  }
  {
    /* 通信が切れた後の送り直しと、合わなかった控えの一覧（番号を出さない・残さない） */
    const o = await open({ width: 1194, height: 700 }, { bd: true }), pg = o.page;
    o.st.offline = true;
    await tap(pg, '[data-g="in"]'); await tap(pg, '#k-panel [data-sid="s4"]'); await keys(pg, '1130'); await tap(pg, '#k-panel [data-k="ok"]'); await pg.waitForTimeout(600);
    const q = await pg.evaluate(() => JSON.parse(localStorage.getItem('kintai_clock_queue') || '[]'));
    t('H: 通信が切れた時の控えは、番号・種類・控えの番号・時刻・選んだ人の職員ID だけ（名前なし）', q.length === 1 && Object.keys(q[0]).sort().join() === 'at,code,id,kind,sid' && q[0].sid === 's4', q);
    await pg.evaluate(() => { const l = JSON.parse(localStorage.getItem('kintai_clock_queue')); l[0].code = '0001'; localStorage.setItem('kintai_clock_queue', JSON.stringify(l)); });   /* 切り替えの前に、今までの番号で控えた打刻のまね */
    o.st.offline = false;
    await pg.reload(); await pg.waitForSelector('#k-body:not([hidden])'); await pg.waitForTimeout(1500);
    const s = await pg.evaluate(() => ({ q: JSON.parse(localStorage.getItem('kintai_clock_queue') || '[]'), f: JSON.parse(localStorage.getItem('kintai_clock_failed') || '[]') }));
    t('H: 今までの番号のまま控えた打刻は、ほかの人の打刻にならず「送れなかった打刻」へ移り、番号を残さない', s.q.length === 0 && s.f.length === 1 && s.f[0].sid === 's4' && s.f[0].code === '0000', s);
    await pg.click('#k-foot button'); await pg.waitForTimeout(500);
    t('H: 送れなかった打刻の一覧に、選んだ名前・種類・時刻・理由が出て、番号は出ない', /選んだ名前 見本 四子/.test(await panel(pg)) && /パスコードが選んだ名前と合わない/.test(await panel(pg)) && !/0000|0001|1130/.test(await panel(pg)), await panel(pg));
    await shot(pg, 'clock-bd-fail');
    await tap(pg, '#k-panel [data-k="back"]'); o.st.down = true;
    if (await pg.$('#k-panel [data-k="home"]')) await tap(pg, '#k-panel [data-k="home"]');
    await tap(pg, '#k-panel [data-k="bycode"]'); await keys(pg, '0405'); await tap(pg, '#k-panel [data-k="ok"]'); await pg.waitForTimeout(500);
    t('H: 番号だけの打刻で通信が切れた時は、同じ番号の人がいると記録されないことと、名前を選ぶ道を知らせる（入れた番号は出さない）', /通信できません。/.test(await panel(pg)) && !/0405/.test(await panel(pg)) && /同じ番号の人がほかにいる時は記録されません。名前が出る人は、最初の画面へ戻って名前を選んでください。/.test(await panel(pg)) && await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, await panel(pg));
    await shot(pg, 'clock-bd-offcode');
    await o.ctx.close();
  }
  {
    /* 事務所の「職員と番号」の表と、番号の表の印刷 */
    const o = await open({ width: 1440, height: 900 }, { page: 'kintai.html' }), pg = o.page;
    await pg.waitForSelector('[data-tab="staff"]', { timeout: 15000 }); await pg.waitForTimeout(1500);
    await pg.evaluate(() => document.querySelector('[data-tab="staff"]').click()); await pg.waitForTimeout(1500);
    const r = await pg.evaluate(() => ({ td: Array.from(document.querySelectorAll('.kl-pin tbody tr')).map((x) => x.children[2].textContent), pr: Array.from(document.querySelectorAll('.print-only tbody tr')).map((x) => x.textContent), re: document.querySelectorAll('[data-act="recode"]').length, over: document.documentElement.scrollWidth - innerWidth }));
    t('H: 「職員と番号」の表と番号の表の印刷は、誕生日の人に「誕生日の4桁」とだけ出し、同じ番号の人がいる印を付ける（値は出さない）', r.td.length === 3 && r.td.every((x) => /^誕生日の4桁/.test(x)) && r.td.filter((x) => /同じ番号の人あり/.test(x)).length === 2 && r.pr.every((x) => /^誕生日の4桁/.test(x)) && r.re === 0 && r.over <= 0 && o.errors.length === 0, r);
    await shot(pg, 'kintai-staff-bd');
    await o.ctx.close();
  }

  /* 「職員と番号」の番号の欄の出し方（種類の答えごと）。架空の3人は職員No の番号（0001〜0003） */
  const kd = (...x) => [200, { ok: true, staff: x.map(([bd, many, own], i) => ({ id: 'sK0' + (i + 1), bd, many, own: !!own })) }];
  const toStaff = async (o) => {
    const pg = o.page;
    await pg.waitForSelector('[data-tab="staff"]', { timeout: 15000 }); await pg.waitForFunction(() => /読み込みました/.test(document.body.textContent), null, { timeout: 15000 });
    await pg.evaluate(() => { window.__pr = 0; window.print = () => { window.__pr++; }; document.querySelector('[data-tab="staff"]').click(); });
  };
  const cells = (pg) => pg.evaluate(() => ({ td: Array.from(document.querySelectorAll('.kl-pin tbody tr')).map((x) => x.children[2].textContent), help: Array.from(document.querySelectorAll('#g-main .help')).map((x) => x.textContent).join(' '), band: Array.from(document.querySelectorAll('#g-main .band')).map((x) => x.textContent).join(' '), pr: window.__pr }));
  const pr = (pg) => pg.evaluate(() => document.querySelector('[data-act="print"]').click());
  await Promise.all([
    async () => {
      const o = await open({ width: 1440, height: 900 }, { page: 'kintai.html', kinds: () => kd([true, false], [false, false], [true, true]) }), pg = o.page;
      await toStaff(o); await pg.waitForFunction(() => /誕生日の4桁/.test((document.querySelector('.kl-pin tbody') || {}).textContent || ''));
      const c = await cells(pg);
      t('H: 誕生日の無い人だけ今までの番号と理由を出す', c.td[0] === '誕生日の4桁' && c.td[1] === '0002職員マスタに誕生日なし' && c.td[2] === '誕生日の4桁同じ番号の人あり' && !/タブレットではこの番号を入れて/.test(c.help), c);
      await pr(pg); t('H: 読み終えていれば番号の表を印刷できる', (await cells(pg)).pr === 1);
      const dlg = async (sid) => { await pg.evaluate((s) => document.querySelector('[data-act="m-vis"][data-sid="' + s + '"]').click(), sid); await pg.waitForTimeout(200); const x = await pg.evaluate(() => document.getElementById('g-dlg').textContent); await pg.evaluate(() => document.getElementById('g-dlg').close()); return x; };
      const has = await pg.evaluate(() => !!document.querySelector('[data-act="m-vis"]'));
      const a = has ? await dlg('sK01') : '', b = has ? await dlg('sK03') : '';
      t('H: 「打刻画面に出さない」の窓: 同じ番号の人がいる人にだけ「打刻できなくなります」と出し、「今までどおり使えます」とは出さない', /番号で打刻する時は使えます/.test(a) && !/打刻できなくなります/.test(a) && /打刻できなくなります/.test(b) && !/番号で打刻する時は使えます/.test(b), { a, b });
      await o.ctx.close();
    },
    async () => {
      /* 0256: 本人が決めた人は値を出さず、理由つきではじめの物へ戻せる */
      const o = await open({ width: 1440, height: 900 }, { page: 'kintai.html', kinds: () => kd([false, false, true], [true, false], [false, false]) }), pg = o.page, sent = [];
      await o.ctx.route(/\/rest\/v1\/rpc\/kintai_pass_reset$/, (route) => { const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
        sent.push(JSON.parse(route.request().postData())); return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: '{"ok":true}' }); });
      await toStaff(o); await pg.waitForFunction(() => /本人が決めた/.test((document.querySelector('.kl-pin tbody') || {}).textContent || ''));
      const c = await cells(pg);
      t('H: 本人が決めた人は「本人が決めたパスコード」とだけ出し、今までの番号を出さない・「はじめのパスコードに戻す」はその人だけ', c.td[0] === '本人が決めたパスコード' && c.td[1] === '誕生日の4桁' && await pg.evaluate(() => Array.from(document.querySelectorAll('[data-act="pass-back"]')).map((x) => x.getAttribute('data-sid')).join()) === 'sK01', c);
      await shot(pg, 'kintai-staff-own');
      await pg.click('[data-act="pass-back"]'); await pg.waitForSelector('#g-dlg[open]'); await shot(pg, 'kintai-pass-back');
      await pg.click('#g-dlg [data-act="pass-back-go"]'); await pg.waitForTimeout(200); const n0 = sent.length;
      await pg.evaluate(() => { const x = document.querySelector('#g-dlg textarea, #g-dlg input[type="text"], #g-dlg #e-reason'); x.value = '見本の理由'; x.dispatchEvent(new Event('input', { bubbles: true })); });
      await pg.click('#g-dlg [data-act="pass-back-go"]'); await pg.waitForTimeout(800);
      t('H: 理由が無い間は送らず、理由つきで1回だけ送って窓を閉じる', n0 === 0 && sent.length === 1 && sent[0].p_staff_id === 'sK01' && sent[0].p_reason === '見本の理由' && !(await pg.$('#g-dlg[open]')) && o.errors.length === 0, { n0, sent, e: o.errors });
      await o.ctx.close();
    },
    async () => {
      const o = await open({ width: 1440, height: 900 }, { page: 'kintai.html', kinds: (n) => (n === 1 ? [500, { message: 'x' }] : kd([true, false], [true, false], [true, false])) }), pg = o.page;
      await toStaff(o); await pg.waitForFunction(() => /読めませんでした。もう一度読む/.test(document.getElementById('g-main').textContent));
      const c = await cells(pg); await pr(pg); const c2 = await cells(pg);
      t('H: 種類を読めない時は、番号を出さずに「もう一度読む」を出し、番号の表を刷らない・読みに行くのは1回', c.td.every((x) => x === '確かめられません') && c2.pr === 0 && o.st.kinds === 1, { c, k: o.st.kinds });
      await shot(pg, 'kintai-staff-err');
      await pg.evaluate(() => document.querySelector('#g-main .band [data-act="m-reload"]').click()); await pg.waitForFunction(() => /誕生日の4桁/.test((document.querySelector('.kl-pin tbody') || {}).textContent || ''));
      t('H: 「もう一度読む」で読み直せる', (await cells(pg)).td.every((x) => x === '誕生日の4桁') && o.st.kinds === 2, o.st.kinds);
      await o.ctx.close();
    },
    ...[['口がまだ無い時（0255 の前）', () => [404, { code: 'PGRST202', message: 'x' }]], ['誕生日の人が1人もいない時（戻した後）', () => kd([false, false], [false, false], [false, false])]].map(([nm, kinds]) => async () => {
      const o = await open({ width: 1440, height: 900 }, { page: 'kintai.html', kinds }), pg = o.page;
      await toStaff(o); await pg.waitForFunction(() => /0001/.test((document.querySelector('.kl-pin tbody') || {}).textContent || ''));
      const c = await cells(pg); await pr(pg);
      t('H: ' + nm + 'は、今までどおり番号と今までの説明を出し、印刷できる', c.td.join() === '0001,0002,0003' && !/誕生日/.test(c.help) && /タブレットではこの番号を入れて打刻します/.test(c.help) && (await cells(pg)).pr === 1, c);
      await o.ctx.close();
    }),
    async () => {
      const o = await open({ width: 1440, height: 900 }, { page: 'kintai.html', kinds: () => kd([true, false], [true, false], [true, false]).concat([2500]) }), pg = o.page;
      await toStaff(o); await pg.waitForFunction(() => /確かめています/.test((document.querySelector('.kl-pin tbody') || {}).textContent || ''));
      await pr(pg); const c = await cells(pg);
      await pg.waitForFunction(() => /誕生日の4桁/.test((document.querySelector('.kl-pin tbody') || {}).textContent || '')); await pr(pg);
      t('H: 種類が届く前は番号の表を刷らず、届いたら刷れる', c.pr === 0 && (await cells(pg)).pr === 1, c);
      await o.ctx.close();
    },
  ].map((f) => f()));

  console.log('\n— J. 5分触らなければ画面を消す —');
  /* 本体の「画面を消さない」（Wake Lock）の偽物: 今いくつ持っているかだけを数える */
  const fakeWake = (page) => page.evaluate(() => {
    window.__held = 0;
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { window.__held++; let on = true; const f = []; return { addEventListener: (n, g) => f.push(g), release: async () => { if (on) { on = false; window.__held--; f.forEach((g) => g()); } } }; } } });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const restAt = (page) => page.evaluate(() => { const r = document.getElementById('k-rest'), b = r.getBoundingClientRect(), h = document.elementFromPoint(innerWidth / 3, innerHeight / 3); return { on: !r.hidden && getComputedStyle(r).display !== 'none', full: b.left === 0 && b.top === 0 && Math.round(b.width) === innerWidth && Math.round(b.height) === innerHeight, bg: getComputedStyle(r).backgroundColor, top: h === r, held: window.__held, v: document.getElementById('k-main').dataset.v }; });
  const ff = async (page, s) => { await page.clock.fastForward(s * 1000); await page.waitForTimeout(150); };
  for (const [vn, vp] of [['iPad 横', { width: 1194, height: 700 }], ['iPad 縦（指）', { width: 820, height: 1180 }]]) {
    const o = await open(vp), pg = o.page; await fakeWake(pg); await pg.waitForTimeout(100);
    /* 指の端末では本物の指の動き（touchstart → touchend → click）で押す */
    const press = async (x, y) => { if (vp.width < 900) await pg.touchscreen.tap(x, y); else await pg.mouse.click(x, y); await pg.waitForTimeout(150); };
    let r = await restAt(pg);
    t('J ' + vn + ': 開いた時は消えていない・本体の画面を点けたままにしている', !r.on && r.held === 1, r);
    await ff(pg, 285); r = await restAt(pg);
    t('J ' + vn + ': 4分45秒では消えない', !r.on && r.held === 1, r);
    await press(3, vp.height - 3); await ff(pg, 285); r = await restAt(pg);
    t('J ' + vn + ': 途中で触ると5分を数え直す（ボタンでない所でも）', !r.on, r);
    await ff(pg, 20); r = await restAt(pg);
    t('J ' + vn + ': 触らずに5分で、全画面が真っ黒の覆いになり、本体が眠れるようにする', r.on && r.full && r.top && r.bg === 'rgb(0, 0, 0)' && r.held === 0, r);
    await shot(pg, 'clock-rest-' + vp.width);
    const g = await pg.evaluate(() => { const b = document.querySelector('[data-g="in"]').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await press(...g); r = await restAt(pg);
    t('J ' + vn + ': 出勤のボタンの位置を押しても、戻るだけで出勤に進まない・点けたままに戻る', !r.on && r.v === 'home' && r.held === 1 && o.st.punches.length === 0, r);
    await ff(pg, 305); await pg.evaluate(() => { document.getElementById('k-rest').click(); document.querySelector('.hdr-btn').click(); }); await pg.waitForTimeout(400);
    t('J ' + vn + ': 黒い画面を続けて2回押しても「← メニュー」へ移らない', /kintai-clock/.test(pg.url()) && !(await restAt(pg)).on);
    await pg.waitForTimeout(500); await press(...g);
    t('J ' + vn + ': 続けて押すと、いつもどおり氏名の画面へ進む', (await restAt(pg)).v === 'pick');
    await pg.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis || 'visible' }); window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); });
    await pg.clock.setSystemTime(new Date(await pg.evaluate(() => Date.now()) + 3600000));   /* 本体が眠っていた間: 時計だけ進み、タイマーは止まる */
    const v0 = (await restAt(pg)).v;
    await pg.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); }); await pg.waitForTimeout(150);
    t('J ' + vn + ': 名前の画面のまま本体が消えて1時間後に点いた時は、前の人の画面を残さず待受', v0 === 'pick' && (await restAt(pg)).v === 'home', v0);
    await pg.waitForTimeout(500); await press(...g);
    await ff(pg, 295); r = await restAt(pg);
    t('J ' + vn + ': 氏名の画面で離れた時は、30秒で待受へ戻り、最後に触ってから5分で消える', !r.on && r.v === 'home', r);
    await ff(pg, 10); t('J ' + vn + ': …5分で消える', (await restAt(pg)).on);
    await pg.keyboard.press('Enter'); await pg.waitForTimeout(150); r = await restAt(pg);
    t('J ' + vn + ': キーでも戻る（戻すだけ）', !r.on && r.v === 'home', r);
    await ff(pg, 305); await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(150); r = await restAt(pg);
    t('J ' + vn + ': 本体が点いて画面が戻った時は、押さなくても待受が出る', !r.on && r.held === 1, r);
    t('J ' + vn + ': 画面の例外 0', o.errors.length === 0, o.errors);
    await o.ctx.close();
  }
  {
    /* 送れない間（通信が切れた）は眠らせない。つながって送り終えたら眠れる */
    const o = await open({ width: 1194, height: 700 }, { bd: true }), pg = o.page; await fakeWake(pg);
    o.st.offline = true;
    await tap(pg, '[data-g="in"]'); await tap(pg, '#k-panel [data-sid="s1"]'); await pg.waitForTimeout(500); await keys(pg, '0405'); await tap(pg, '#k-panel [data-k="ok"]');
    await pg.waitForFunction(() => /控えました/.test(document.getElementById('k-panel').textContent), null, { timeout: 15000 });
    await ff(pg, 10); await ff(pg, 300); let r = await restAt(pg);
    const n = () => pg.evaluate(() => JSON.parse(localStorage.getItem('kintai_clock_queue') || '[]').length);
    t('J 送信待ちの打刻がある時: 5分で黒くなるが、本体は眠らせない（送り直しを続ける）', r.on && r.held === 1 && await n() === 1, r);
    o.st.offline = false; await ff(pg, 31); await pg.waitForFunction(() => window.__held === 0, null, { timeout: 5000 }).catch(() => {}); r = await restAt(pg);
    t('J 送信待ちの打刻がある時: 黒いままで送り終え、そのあと本体が眠れるようになる', r.on && r.held === 0 && await n() === 0, r);
    await o.ctx.close();
  }
  {
    /* 電源ボタンで消していた間など、黒い覆いが出ていない時も、画面が戻ったら控えをすぐ送る（30秒を待たない） */
    const o = await open({ width: 1194, height: 700 }, { bd: true }), pg = o.page;
    o.st.offline = true;
    await tap(pg, '[data-g="in"]'); await tap(pg, '#k-panel [data-sid="s1"]'); await pg.waitForTimeout(500); await keys(pg, '0405'); await tap(pg, '#k-panel [data-k="ok"]');
    await pg.waitForFunction(() => /控えました/.test(document.getElementById('k-panel').textContent), null, { timeout: 15000 });
    o.st.offline = false; const n0 = o.st.punches.length;
    await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(600);
    t('J 画面が戻った時に、控えの打刻をすぐ送る', o.st.punches.length === n0 + 1 && await pg.evaluate(() => JSON.parse(localStorage.getItem('kintai_clock_queue') || '[]').length) === 0, [n0, o.st.punches.length]);
    await o.ctx.close();
  }

  console.log('\n— K. 打刻を捨てない・自分で直る（2026-12-26） —');
  await Promise.all([(async () => {
    const { ctx, page, st, errors } = await open({ width: 1180, height: 820 });
    const q = () => page.evaluate(() => JSON.parse(localStorage.getItem('kintai_clock_queue') || '[]'));
    t('K 端末の印が無い端末では作る', /^[0-9a-f]{32}$/.test(await page.evaluate(() => localStorage.getItem('su_device_key') || '')));
    st.down5 = true;
    await tap(page, '#k-kinds [data-g="in"]'); await tap(page, '#k-panel [data-sid="s1"]'); await page.waitForTimeout(500); await keys(page, '1234'); await tap(page, '#k-panel [data-k="ok"]');
    await page.waitForSelector('#k-panel .done'); const m1 = await page.innerText('#k-panel');
    t('K サーバーの不調で確かめられない時も「控えました」と出て、控えに1件', /出勤を控えました/.test(m1) && (await q()).length === 1 && (await q())[0].sid === 's1', m1);
    await shot(page, 'clock_k_hold'); await page.clock.runFor(5000);
    st.down5 = false; await page.clock.runFor(31000); await page.waitForTimeout(500);
    t('K 直ったら自動で送り、送信待ちが消える', (await q()).length === 0 && st.punches.slice(-1)[0].p_offline === true && !/送信待ち/.test(await page.innerText('#k-foot')), await page.innerText('#k-foot'));
    /* 新しい版: 画面の HTML の版だけを替えて出す */
    const html = fs.readFileSync(path.join(ROOT, 'kintai-clock.html'), 'utf8').replace(/kintai-clock\.js\?v=[0-9.-]+/g, 'kintai-clock.js?v=2099-01-01');
    await ctx.route(/\/kintai-clock\.html/, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
    await page.evaluate(() => { window.__old = 1; });
    await page.clock.fastForward(29 * 60000);   /* 29分は一気に送る（1秒ごとの時計を1740回回さない）。版の確かめが走る最後の3分だけ、1つずつ回す */ const before = await page.evaluate(() => window.__old === 1);
    /* 画面は版の確かめを、画面の時計の12秒で諦める（次は30分後）。3分を一気に回すと、込んだ機械では本物の読み込みより先に12秒が過ぎて読み込み直さない（2026-12-26 GitHub で1回）。5秒ずつ進め、読み込みの答えが届くのを待ってから次へ進める */
    let loaded = false, busy = 0; page.once('load', () => { loaded = true; });
    const own = (r) => /\.(html|js)(\?|$)/.test(r.url());
    page.on('request', (r) => { if (own(r)) busy++; }); for (const ev of ['requestfinished', 'requestfailed']) page.on(ev, (r) => { if (own(r)) busy--; });
    const settle = async () => { for (let i = 0, calm = 0; i < 300 && calm < 2 && !loaded; i++) { await page.waitForTimeout(50); calm = busy > 0 ? 0 : calm + 1; } };
    for (let i = 0; i < 36 && !loaded; i++) { await page.clock.runFor(5000).catch(() => {}); await settle(); }
    const ok = loaded;
    await page.waitForSelector('#k-body:not([hidden])', { timeout: 15000 });
    t('K 新しい版が出たら、だれも触っていない時に自分で読み込み直して、また打刻できる', before && ok && await page.evaluate(() => !window.__old && !!document.querySelector('script[src="kintai-clock.js?v=2099-01-01"]')), [before, ok]);
    t('K 画面のエラー 0', errors.length === 0, errors);
    await ctx.close();
  })(), (async () => {
    /* 起動の時に通信できない: 覆いが出て、つながれば自分で開く */
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
    await ctx.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); }, FX.storage);
    for (const r of FX.routes) await ctx.route(r.match, r.handle);
    let down = true; await ctx.route(FX.URL + '/**', (route) => (down ? route.abort('internetdisconnected') : route.fallback()));
    const page = await ctx.newPage(); await page.clock.install({ time: FIXED }); await page.clock.resume();
    await page.goto(srv.url + '/kintai-clock.html');
    await page.waitForFunction(() => /もう一度確かめる/.test(document.body.innerText), null, { timeout: 20000 });
    down = false; await page.clock.runFor(21000);
    const ok = await page.waitForSelector('#k-body:not([hidden])', { timeout: 15000 }).then(() => true, () => false);
    t('K 起動の時に通信できなくても、つながれば押さずに開く・覆いは消える', ok && !/もう一度確かめる/.test(await page.evaluate(() => document.body.innerText)));
    await ctx.close();
  })()]);

  for (const [vn, vp] of [['iPad 横', { width: 1024, height: 768 }], ['iPhone', { width: 390, height: 844 }]]) {
    console.log('\n— L. 休憩の打刻（' + vn + '） —');
    const vis = (page, sel) => page.evaluate((q) => { const b = document.querySelector(q); if (!b) return false; const r = b.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && r.height >= 44 && r.right <= innerWidth && r.bottom <= innerHeight && !!h && (h === b || b.contains(h)); }, sel);
    let o = await open(vp);
    t('L ' + vn + ': 設定が切の時は、待受に休憩のボタンを出さない', !(await vis(o.page, '#k-brk [data-g="break_start"]')) && await vis(o.page, '#k-kinds [data-g="in"]'));
    await o.ctx.close();
    o = await open(vp, { brk: true });
    const four = []; for (const q of ['#k-kinds [data-g="in"]', '#k-kinds [data-g="out"]', '#k-brk [data-g="break_start"]', '#k-brk [data-g="break_end"]']) four.push(await vis(o.page, q));
    t('L ' + vn + ': 設定が入の時は、待受の4つのボタンが送らずに見えて押せる', four.every(Boolean), four);
    t('L ' + vn + ': 横にはみ出さない', await o.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(o.page, 'clock-brk-home-' + vp.width);
    for (const k of ['break_start', 'break_end']) {
      await tap(o.page, '#k-brk [data-g="' + k + '"]');
      await o.page.waitForSelector('#k-panel [data-sid="s2"]', { timeout: 5000 });
      await shot(o.page, 'clock-brk-pick-' + k + '-' + vp.width);
      await tap(o.page, '#k-panel [data-sid="s2"]');
      await keys(o.page, '2345'); await tap(o.page, '#k-panel [data-k="ok"]'); await o.page.waitForTimeout(600);
      if (await o.page.$('#k-panel [data-sure="1"]')) await tap(o.page, '#k-panel [data-sure="1"]');
      await o.page.waitForTimeout(500);
      const last = o.st.punches[o.st.punches.length - 1];
      t('L ' + vn + ': ' + k + ' を1件だけ、選んだ人の職員ID つきで送る', o.st.punches.length === (k === 'break_start' ? 1 : 2) && last.p_kind === k && last.p_staff_id === 's2', o.st.punches);
      await shot(o.page, 'clock-brk-done-' + k + '-' + vp.width);
      await tap(o.page, '#k-panel'); await o.page.waitForTimeout(400);
      o.st.onBreak = k === 'break_start';
    }
    o.st.onBreak = true;
    await byCode(o.page, '2345');
    await o.page.waitForSelector('#k-panel [data-p="out"]', { timeout: 5000 });
    t('L ' + vn + ': 休憩中の人には「休憩から戻る」を勧める', await o.page.evaluate(() => { const b = document.querySelector('#k-panel [data-p="break_end"]'); return !!b && b.classList.contains('sug'); }) && await vis(o.page, '#k-panel [data-p="break_end"]') && await vis(o.page, '#k-panel [data-k="back"]'));
    await tap(o.page, '#k-panel [data-p="out"]'); await o.page.waitForTimeout(300);
    t('L ' + vn + ': 休憩中に「退勤」を押すと確かめる（まだ送らない）', /休憩から戻る打刻がまだです/.test(await o.page.textContent('#k-panel')) && o.st.punches.length === 2);
    t('L ' + vn + ': 画面の例外 0', o.errors.length === 0, o.errors);
    await o.ctx.close();
  }

  /* ── U. 本人の取り消し（2026-12-30・本人指示・統合 0277） ── */
  const measureBtn = (page, sel) => page.evaluate((q) => {
    const b = document.querySelector(q); if (!b) return null;
    const W = window.innerWidth, H = window.innerHeight, r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(Math.min(W - 1, Math.max(0, r.left + r.width / 2)), Math.min(H - 1, Math.max(0, r.top + r.height / 2)));
    return { text: b.textContent.trim(), h: Math.round(r.height), inView: r.left >= 0 && r.right <= W + 0.5 && r.top >= 0 && r.bottom <= H + 0.5, self: !!hit && (hit === b || b.contains(hit)), over: document.scrollingElement.scrollWidth > W };
  }, sel);
  const nameIn = async (page, kind, sid, code) => {
    await tap(page, '[data-g="' + kind + '"]'); await page.waitForSelector('#k-panel [data-sid="' + sid + '"]', { timeout: 10000 });
    await tap(page, '#k-panel [data-sid="' + sid + '"]'); await page.waitForSelector('main[data-v="pass"]', { timeout: 10000 });
    await page.clock.fastForward(900); await keys(page, code); await page.click('#k-panel [data-k="ok"]');
    await page.waitForSelector('main[data-v="done"]', { timeout: 10000 });
  };
  for (const [vn, vp] of [['iPad 横', { width: 1024, height: 768 }], ['iPhone', { width: 390, height: 844 }]]) {
    console.log('\n— U. 本人の取り消し（' + vn + '） —');
    let o = await open(vp);
    await nameIn(o.page, 'in', 's1', '1234');
    let m = await measureBtn(o.page, '#k-panel .d-undo');
    t('U ' + vn + ': 完了の画面に「いまの打刻を取り消す」が見えて押せる（高さ 44px 以上・横にはみ出さない）', !!m && m.text === 'いまの打刻を取り消す' && m.h >= 44 && m.inView && m.self && !m.over, m);
    await shot(o.page, 'clock-undo-done-' + vp.width);
    await tap(o.page, '#k-panel .d-undo');
    await o.page.waitForSelector('main[data-v="undo"]', { timeout: 10000 });
    t('U ' + vn + ': 取り消しの画面に、名前・種類・時刻と本人のパスコードの案内が出る', /出勤 09:00 見本 一郎 さん/.test(await o.page.textContent('#k-panel .who')) && (await o.page.textContent('#k-lbl')) === 'この打刻を取り消します。本人のパスコードを入れてください', await o.page.textContent('#k-panel'));
    await shot(o.page, 'clock-undo-pass-' + vp.width);
    await o.page.clock.fastForward(900); await keys(o.page, '9999');
    t('U ' + vn + ': 入れたパスコードは●で隠す', (await o.page.textContent('#k-code')) === '●●●●');
    await o.page.click('#k-panel [data-k="ok"]');
    await o.page.waitForSelector('#k-panel .msg.ng', { timeout: 10000 });
    t('U ' + vn + ': パスコードが違えば、あと2回と知らせて入れ直せる', /パスコードが違います。もう一度入れてください（あと 2 回）。/.test(await o.page.textContent('#k-panel .msg.ng')) && (await o.page.getAttribute('main', 'data-v')) === 'undo');
    await o.page.clock.fastForward(900); await keys(o.page, '1234'); await o.page.click('#k-panel [data-k="ok"]');
    await o.page.waitForSelector('#k-panel.tone-undo .d-kind', { timeout: 10000 });
    const u = o.st.undos || [];
    t('U ' + vn + ': 本人のパスコードで取り消せる（送るのは控えの番号・パスコード・端末の印だけ）', (await o.page.textContent('#k-panel .d-kind')) === '出勤を取り消しました' && /事務所の画面に「本人が取り消した」と残ります。/.test(await o.page.textContent('#k-panel .d-sub')) && u.length === 2 && Object.keys(u[1]).sort().join() === 'p_client_id,p_code,p_device' && u[1].p_client_id === o.st.punches[0].p_client_id, u);
    await shot(o.page, 'clock-undo-ok-' + vp.width);
    /* 待受の1分: 次の打刻の後、完了の画面が終わっても待受から取り消せる。1分を過ぎたら出さない */
    await o.page.clock.fastForward(4200); await o.page.waitForSelector('main[data-v="home"]', { timeout: 10000 });
    t('U ' + vn + ': 取り消した後の待受には、取り消すボタンを出さない', (await o.page.$$('#k-panel [data-k="undo"]')).length === 0);
    await nameIn(o.page, 'out', 's1', '1234');
    await o.page.clock.fastForward(4200); await o.page.waitForSelector('main[data-v="home"]', { timeout: 10000 });
    await o.page.waitForSelector('#k-panel .undo', { timeout: 10000 });
    m = await measureBtn(o.page, '#k-panel .undo');
    t('U ' + vn + ': その後の待受にも1分だけ出る（だれの・どの打刻か・高さ 44px 以上・横にはみ出さない）', !!m && m.text === 'いまの打刻を取り消す（見本 一郎 さん・退勤 09:00）' && m.h >= 44 && m.inView && m.self && !m.over, m);
    const kd = await measureBtn(o.page, '#k-kinds [data-g="in"]'), hc = await measureBtn(o.page, '#k-panel .h-code');
    t('U ' + vn + ': 出勤・退勤と「番号で打刻」は今までどおり見えて押せる', !!kd && kd.inView && kd.self && !!hc && hc.inView && hc.self, { kd, hc });
    await shot(o.page, 'clock-undo-home-' + vp.width);
    const keysLs = await o.page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter((k) => /undo/i.test(k) || /見本/.test(localStorage.getItem(k) || sessionStorage.getItem(k) || '')));
    t('U ' + vn + ': 取り消しの一覧・名前を端末に残さない', keysLs.length === 0, keysLs);
    await o.page.clock.fastForward(61000); await o.page.waitForTimeout(300);
    t('U ' + vn + ': 1分を過ぎたら待受から消える', (await o.page.$$('#k-panel [data-k="undo"]')).length === 0 && (await o.page.getAttribute('main', 'data-v')) === 'home');
    t('U ' + vn + ': 画面の例外 0', o.errors.length === 0, o.errors);
    await o.ctx.close();
  }
  for (const down of [true, false]) {
    /* 帯が消えた直後の押し（本人指示 2026-12-31）: 下へ送ってある時は、送りの位置が詰まって上のボタンもずれるので「出勤」も無視する。
       送っていない時は「出勤」は動かないので、そのまま受ける */
    const o = await open({ width: 390, height: 430 });
    await nameIn(o.page, 'out', 's1', '1234');
    await o.page.clock.fastForward(4200); await o.page.waitForSelector('#k-panel .undo', { timeout: 10000 });
    const y0 = await o.page.evaluate((d) => { window.scrollTo(0, d ? 99999 : 0); return document.scrollingElement.scrollTop; }, down);
    await o.page.clock.fastForward(61000);
    const r = await o.page.evaluate(() => { const y = document.scrollingElement.scrollTop, gone = !document.querySelector('#k-panel [data-k="undo"]'); document.querySelector('#k-kinds [data-g="in"]').click(); return { y, gone, v: document.querySelector('main').getAttribute('data-v') }; });
    if (down) {
      t('U 送り: 下へ送ってある時に帯が消えると送りの位置が詰まり、直後の「出勤」の押しは無視する', y0 > 0 && r.gone && r.y < y0 && r.v === 'home', { y0, r });
      await tap(o.page, '#k-kinds [data-g="in"]'); await o.page.waitForTimeout(200);
      t('U 送り: 少し待てば「出勤」は今までどおり押せる', (await o.page.getAttribute('main', 'data-v')) !== 'home');
    } else {
      t('U 送り: 送っていない時は、帯が消えた直後でも「出勤」の押しを受ける', r.gone && r.y === y0 && r.v !== 'home', { y0, r });
    }
    t('U 送り: 画面の例外 0', o.errors.length === 0, o.errors);
    await o.ctx.close();
  }
  {
    /* 口がまだ無い時（統合 0277 を流す前に画面だけ新しくなった時）: 事務所へ案内し、以後は出さない（今までの画面のまま） */
    const o = await open({ width: 1024, height: 768 }, { noUndo: true });
    await nameIn(o.page, 'in', 's1', '1234');
    await tap(o.page, '#k-panel .d-undo'); await o.page.waitForSelector('main[data-v="undo"]', { timeout: 10000 });
    await o.page.clock.fastForward(900); await keys(o.page, '1234'); await o.page.click('#k-panel [data-k="ok"]');
    await o.page.waitForSelector('main[data-v="home"] #k-panel .msg.warn', { timeout: 10000 });
    t('U 口が無い時: 「まだ取り消しを使えません」と事務所へ案内する', /この端末では、まだ取り消しを使えません。取り消しは事務所に頼んでください。/.test(await o.page.textContent('#k-panel .msg.warn')) && (await o.page.$$('#k-panel [data-k="undo"]')).length === 0);
    await nameIn(o.page, 'out', 's1', '1234');
    t('U 口が無い時: 次の打刻の完了の画面には出さない・打刻は今までどおり記録できる', (await o.page.$$('#k-panel [data-k="undo"]')).length === 0 && (await o.page.textContent('#k-panel .d-kind')) === '退勤' && o.st.punches.length === 2 && o.errors.length === 0, o.errors);
    await o.ctx.close();
  }

  console.log('\n— D. 覆い（ログインしていない時） —');
  for (const pg of ['kintai-clock.html', 'kintai.html']) {
    const shots = {};
    for (const which of ['new', 'old']) {
      const o = await open({ width: 1024, height: 768 }, { noLogin: true, page: pg, oldCss: which === 'old' });
      await o.page.waitForSelector('#su-app-gate', { timeout: 15000 });
      await o.page.waitForTimeout(800);
      if (which === 'new') {
        const g = await o.page.evaluate(() => {
          const b = document.getElementById('su-app-gate'), r = b.getBoundingClientRect(), cs = getComputedStyle(b);
          const hit = document.elementFromPoint(512, 600);
          const under = Array.from(document.body.children).filter((c) => c !== b && c.getClientRects().length > 0 && getComputedStyle(c).display !== 'none').map((c) => c.id || c.tagName);
          return { full: r.left === 0 && r.top === 0 && Math.round(r.width) === window.innerWidth && Math.round(r.height) === window.innerHeight, pos: cs.position, z: cs.zIndex, hitIn: !!hit && b.contains(hit), under };
        });
        t('D ' + pg + ': 覆いは全画面（fixed・最前面）で、下の画面は出さず押せない', g.full && g.pos === 'fixed' && +g.z >= 2147483000 && g.hitIn && g.under.length === 0, g);
      }
      shots[which] = await o.page.screenshot({ animations: 'disabled', caret: 'hide' });   /* 回る印の途中の絵で違いが出ないように */
      if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'gate-' + pg.replace('.html', '') + '-' + which + '.png'), shots[which]);
      await o.ctx.close();
    }
    t('D ' + pg + ': 覆いの絵は直す前の決まり（裸の .sug）と画素まで同じ', Buffer.compare(shots.new, shots.old) === 0);
  }
} finally {
  await browser.close();
  await srv.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
