/* check/dcr_day_e2e.mjs — デイ利用表「当日の変更」のタブの通し試験（2026-12-07 新設）
 *   node check/dcr_day_e2e.mjs [--shots <保存先>]
 *
 * 何を守るか（本人指示 2026-12-07「申し出→事務所が承認した時だけ週間計画のその日の予定に入る」）:
 *   1. 現場の端末（現場のアカウント）は申し出を送れる。送るのは共通 DB の申し出の口（dcr_day_req_add）だけで、
 *      週間計画の塊の保存（kv_put）・Google へは何も送らない。送る中身に氏名・誰が（名乗り）を入れない
 *   2. 現場の端末には「承認して反映」「却下」のボタンが出ない（サーバーの can_decide が false）
 *   3. 事務所のアカウントは「承認して反映」を押せ、押した後に週間計画を取り直す（kv_get がもう1回）。
 *      承認の後は「この日の通所」の表に変更（◆・来ない）が出る
 *   4. ログインしていない端末・週間計画を切り替える前の端末は、理由の文だけを出し、申し出の口を呼ばない
 *   5. 5つのタブ（一覧表・薬用・利用登録表・週間名簿・利用表）の中身は、当日の変更のタブを足しても変わらない
 *   6. 当日の変更のタブでは印刷しない（印刷のボタンは知らせだけ・@media print で隠す）
 *   7. 検品の指摘（2026-12-07）: 時間切れの後の押し直しは同じ印（二重にならない）・入力中は裏の描き直しで入れかけを消さない・
 *      現場の端末では事務所のアカウントでも承認のボタンを出さない・ほかの端末で承認された分は一覧を読んだ時に週間計画を取り直す・
 *      置き換わった承認に「載っていません」を出さない
 *   8. ケアログで休み（2026-12-23）: ケアログで今日〔休み〕にした方を「この日の通所」に出す。読むだけで、人数・週間計画・申し出は変えない。
 *      承認済みの休みの方・今日でない日には出さない。旗が切・口がまだ無い・断られた時は何も出さず、無い口を繰り返し呼ばない
 * ★通信は全部横取りする（外へは出ない）。データは check/fixtures/flow.mjs の架空の入居者だけ。
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as F from './fixtures/flow.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const shots = args.shots ? path.resolve(args.shots) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = loadPlaywright();

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 400))); }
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

/* 今日から14日先までのうち、架空の方のデイの曜日（月曜＝0）の日（日本時間） */
function nextMonday() {
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  for (let i = 0; i < 8; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + i));
    if (d.getUTCDay() === 1) return d.toISOString().slice(0, 10);
  }
  return '';
}
const DAY = nextMonday();

const srv = await startServer(repoDir);
const browser = await chromium.launch();
const FLAGS_ON = { supabase: { ...F.FLAGS_OFF.supabase, care_schedule_v2: true, master_live: true } };
const NAMES = F.masterRecords().map((r) => r.name);
const shared = { reqs: [] };   // 共通 DB の申し出の表の偽物（端末をまたいで同じ）

async function run({ device = 'office', role = 'office', flags = FLAGS_ON, kv = null, failAdd = 0, rest = null }) {
  const st = { failAdd, sb: [], gas: [], ext: [], errors: [], kv: kv || { rev: 3, data: F.careDb() }, puts: [], adds: [], decides: [], kvGets: 0 };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  const s = F.storage(device);
  delete s.rmaster_cfg; delete s.su_sync_common; delete s.ws_settings;
  if (!role) delete s['sb-jhbernqawjrzqwrmqrih-auth-token'];
  s.su_backend_flags = JSON.stringify(flags);
  s.dcr_activeTab = 'sc-today';
  await context.addInitScript((x) => { try { if (localStorage.getItem('__seeded') === '1') return; for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v); localStorage.setItem('__seeded', '1'); } catch (e) {} }, s);
  const base = F.supabase(st, role || 'office');
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  await context.route('**/*', (route) => {
    const req = route.request();
    const u = req.url();
    if (u.startsWith(srv.url + '/')) {
      if (/^[^?]*\/su-backend\.json(\?|$)/.test(u.slice(srv.url.length))) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(flags) });
      return route.continue();
    }
    if (u.startsWith('https://script.google.com/')) { st.gas.push(u.slice(0, 80)); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"error":"test"}' }); }
    if (u.startsWith(F.SB + '/')) {
      const m = /\/rest\/v1\/rpc\/(kv_get|kv_put|kv_head|res_mode_get|res_roster|dcr_day_req_add|dcr_day_req_list|dcr_day_req_decide|dcr_day_req_withdraw|daycare_rest_list)$/.exec(new URL(u).pathname);
      if (!m || req.method() === 'OPTIONS') return base(route);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
      st.sb.push(req.method() + ' /rest/v1/rpc/' + m[1]);
      const isOffice = role === 'office' || role === 'admin';
      let out;
      if (m[1] === 'kv_get') { st.kvGets++; out = { ok: true, rev: st.kv.rev, data: st.kv.data, updatedAt: '' }; }
      else if (m[1] === 'kv_head') out = { revs: { [b.p_keys && b.p_keys[0]]: st.kv.rev } };
      else if (m[1] === 'kv_put') { st.puts.push(b.p_data); out = { ok: false, conflict: true, rev: st.kv.rev }; }
      else if (m[1] === 'dcr_day_req_add') {
        st.adds.push(b);
        const p = b.p || {};
        const again = shared.reqs.find((r) => r.k === p.k);
        if (again) out = { ok: true, id: again.id, again: true };
        else {
          const row = { id: '00000000-0000-4000-8000-' + String(shared.reqs.length + 1).padStart(12, '0'), k: p.k, d: p.d, res: p.id, kind: p.kind,
            s: p.s || null, e: p.e || null, b: p.b === true, note: p.note || '', status: 'pending',
            req_who: 'test-' + role, req_at: '2026-12-07T01:00:00Z', dec_who: '', dec_at: null, by: role };
          shared.reqs.push(row);
          out = { ok: true, id: row.id };
          /* 届いたのに答えが返らない場面（共通 DB には入った・画面には失敗に見える） */
          if (st.failAdd > 0) { st.failAdd--; return route.fulfill({ status: 500, contentType: 'application/json', headers: cors, body: '{"message":"test"}' }); }
        }
      }
      else if (m[1] === 'dcr_day_req_list') {
        out = { ok: true, can_decide: isOffice,
          rows: shared.reqs.filter((r) => r.d >= b.p_from && r.d <= b.p_to).map((r) => {
            /* 共通 DB と同じ: 載っているか＝その方の dcrDay に申し出の id がある・置き換わった＝同じ方・同じ日に後から承認した別の申し出がある */
            const res = st.kv.data.residents.find((x) => String(x.id) === r.res) || {};
            const sup = r.status === 'approved' && shared.reqs.some((z) => z !== r && z.res === r.res && z.d === r.d && z.status === 'approved' && (z.applied || 0) > (r.applied || 0));
            return { ...r, mine: r.by === role, superseded: sup,
              reflected: r.status === 'approved' ? (res.dcrDay || []).some((x) => x.rq === r.id) : null };
          }) };
      }
      else if (m[1] === 'dcr_day_req_decide') {
        st.decides.push(b);
        const r = shared.reqs.find((x) => x.id === b.p_id);
        if (!isOffice) out = { ok: false, error: 'forbidden' };
        else if (!r) out = { ok: false, error: 'missing' };
        else {
          r.status = b.p_ok ? 'approved' : 'rejected'; r.dec_who = 'test-' + role; r.dec_at = '2026-12-07T02:00:00Z';
          if (b.p_ok) {
            const res = st.kv.data.residents.find((x) => String(x.id) === r.res);
            res.dcrDay = [{ d: r.d, k: r.kind, rq: r.id }].concat((res.dcrDay || []).filter((x) => x.d !== r.d));
            st.kv.rev += 1; r.applied = st.kv.rev;
          }
          out = { ok: true, rev: st.kv.rev };
        }
      }
      else if (m[1] === 'dcr_day_req_withdraw') out = { ok: true };
      else if (m[1] === 'daycare_rest_list') {
        /* 既定は、口がまだ無い共通 DB（ケアログの移行 0076 の前） */
        const a = rest || { status: 404, body: { code: 'PGRST202', message: 'test' } };
        st.restAsk = (st.restAsk || []).concat([b]);
        if (a.status !== 200) return route.fulfill({ status: a.status, contentType: 'application/json', headers: cors, body: JSON.stringify(a.body) });
        out = a.body;
      }
      else if (m[1] === 'res_mode_get') out = { mode: 'live', stateRev: 1 };
      else out = { ok: true, rows: [] };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(out) });
    }
    st.ext.push(req.method() + ' ' + u.slice(0, 120));
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => st.errors.push(String(e && e.message).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  await page.goto(srv.url + '/daycare-roster.html', { waitUntil: 'load' });
  return { page, st, context };
}
const boxText = (page) => page.evaluate(() => (document.getElementById('dcrDayBox') || {}).innerText || '');

t('試験の日（今日から8日以内の月曜）を決められた', !!DAY, DAY);

/* 1・2: 現場の端末（現場のアカウント）が申し出る */
let kvShared = null;
{
  const E = await run({ device: 'field', role: 'field', failAdd: 1 });
  kvShared = E.st.kv;
  const ready = await waitFor(async () => (await boxText(E.page)).includes('変更を申し出る'));
  t('現場: 当日の変更のタブが開き、申し出の窓が出る', !!ready, await boxText(E.page));
  await E.page.selectOption('#ddDay', DAY);
  await waitFor(async () => (await E.page.locator('#ddRes option').count()) > 1);
  const opts = await E.page.locator('#ddRes option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
  t('現場: 休みの候補は、その曜日にデイの予定のある方だけ（架空の4名）', opts.length === 4, opts);
  await E.page.selectOption('#ddRes', opts[0]);
  await E.page.fill('#ddNote', '架空の理由');
  /* 入力中に裏の描き直し（一覧の読み直し・本体の描き直し）が来ても、入れかけの文字と焦点は残る */
  await E.page.focus('#ddNote');
  await E.page.keyboard.type('です');
  await E.page.evaluate(() => { window.DcrDay.render(); window.DcrDay.render(); });
  t('現場: 入力中の裏の描き直しで、入れかけの理由と焦点が消えない',
    (await E.page.inputValue('#ddNote')) === '架空の理由です' && (await E.page.evaluate(() => document.activeElement && document.activeElement.id)) === 'ddNote');
  await E.page.click('.dd-send');
  const sent = await waitFor(() => E.st.adds.length > 0);
  t('現場: 申し出は共通 DB の申し出の口（dcr_day_req_add）へ送る', !!sent, E.st.sb);
  const p = sent ? E.st.adds[0].p : {};
  t('現場: 送るのは印・日付・番号・種類・理由だけ（氏名・誰がの名乗りは送らない）', Object.keys(p).sort().join() === 'd,id,k,kind,note' && p.d === DAY && p.kind === 'absent', p);
  const sentText = JSON.stringify(E.st.adds);
  t('現場: 送る中身に架空の方の氏名が入っていない', !NAMES.some((n) => sentText.includes(n)));
  /* 1回目は届いたのに失敗に見えた → 一覧を読み直して承認待ちが見える。押し直しは同じ印で、二重に作らない */
  const relisted = await waitFor(async () => (await boxText(E.page)).includes('承認待ち'));
  t('現場: 送れなかったように見えた時も一覧を読み直し、届いていた承認待ちが見える', !!relisted, await boxText(E.page));
  await E.page.click('.dd-send');
  const twice = await waitFor(() => E.st.adds.length > 1);
  t('現場: 押し直しは同じ印で送り、申し出は1件のまま', !!twice && E.st.adds[1].p.k === E.st.adds[0].p.k && shared.reqs.length === 1, { adds: E.st.adds.map((a) => a.p.k), n: shared.reqs.length });
  await E.page.waitForTimeout(800);
  t('現場: 申し出ではその場で週間計画を書かない（kv_put を送らない）', E.st.puts.length === 0, E.st.sb);
  const listed = await waitFor(async () => (await boxText(E.page)).includes('承認待ち'));
  t('現場: 一覧に「承認待ち」で出る', !!listed, await boxText(E.page));
  t('現場: 「承認して反映」「却下」のボタンが無い', (await E.page.getByRole('button', { name: /承認して週間計画に入れる|却下/ }).count()) === 0);
  t('現場: 「取り下げ」は出る（自分の申し出）', (await E.page.locator('#dcrDayBox button', { hasText: '取り下げ' }).count()) === 1);
  t('現場: タブの名前に承認待ちの件数が出る', /承認待ち1/.test(await E.page.textContent('.tnav button[data-sc="sc-today"]')));
  t('現場: Google へは何も送らない', E.st.gas.length === 0, E.st.gas);
  t('現場: 外へは出ない', E.st.ext.length === 0, E.st.ext);
  t('現場: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  if (shots) await E.page.screenshot({ path: path.join(shots, 'dcr-day-field.png'), fullPage: true });
  await E.context.close();
}

/* 3: 事務所のアカウントが承認する */
{
  const E = await run({ device: 'office', role: 'office', kv: kvShared });
  await waitFor(async () => (await boxText(E.page)).includes('変更を申し出る'));
  await E.page.selectOption('#ddDay', DAY);
  const btn = E.page.locator('#dcrDayBox button', { hasText: '承認して反映' });
  await btn.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  t('事務所: 「承認して反映」が出る', (await btn.count()) === 1);
  const before = E.st.kvGets;
  await btn.first().click();
  const dec = await waitFor(() => E.st.decides.length > 0);
  t('事務所: 承認は共通 DB の承認の口（dcr_day_req_decide）へ送る（番号と可否だけ）', !!dec && Object.keys(E.st.decides[0]).sort().join() === 'p_id,p_ok' && E.st.decides[0].p_ok === true, E.st.decides);
  const re = await waitFor(() => E.st.kvGets > before);
  t('事務所: 承認の後に週間計画を取り直す（kv_get がもう1回）', !!re, { before, after: E.st.kvGets });
  const shown = await waitFor(async () => { const tx = await boxText(E.page); return tx.includes('承認済み') && tx.includes('来ない') ? tx : null; });
  t('事務所: 承認の後、一覧は「承認済み」・この日の通所の表で「来ない」になる', !!shown, await boxText(E.page));
  t('事務所: 画面は週間計画の塊を書かない（kv_put を送らない）', E.st.puts.length === 0, E.st.sb);
  t('事務所: Google へは何も送らない', E.st.gas.length === 0, E.st.gas);
  t('事務所: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  if (shots) await E.page.screenshot({ path: path.join(shots, 'dcr-day-office.png'), fullPage: true });

  /* 5・6: ほかのタブと印刷 */
  await E.page.click('#tnav [data-sc="sc-roster"]').catch(() => {});
  const listTx = await waitFor(async () => { const tx = await E.page.evaluate(() => document.body.innerText); return NAMES.some((n) => tx.includes(n)) ? tx : null; });
  t('事務所: 利用表のタブに戻れて、架空の方が並ぶ', !!listTx);
  await E.page.click('#tnav [data-sc="sc-today"]');
  await E.page.emulateMedia({ media: 'print' });
  const hidden = await E.page.evaluate(() => { const s = document.getElementById('sc-today'); return !!s && getComputedStyle(s).display === 'none'; });
  t('事務所: 印刷では当日の変更のタブを出さない', hidden);
  await E.page.emulateMedia({ media: 'screen' });
  await E.context.close();
}

/* 7: 現場の端末に事務所のアカウントでログインした時は、承認のボタンを出さない（現場の端末は見るだけ） */
{
  const r2 = shared.reqs.length;
  const first = shared.reqs.find((x) => x.status === 'approved');
  const other = kvShared.data.residents.slice(0, 4).find((x) => String(x.id) !== first.res);
  shared.reqs.push({ id: '00000000-0000-4000-8000-0000000000f2', k: 'x-2', d: DAY, res: String(other.id), kind: 'absent', s: null, e: null, b: false, note: '',
    status: 'pending', req_who: 'test-field', req_at: '2026-12-07T01:00:00Z', dec_who: '', dec_at: null, by: 'field' });
  const E = await run({ device: 'field', role: 'office', kv: kvShared });
  await waitFor(async () => (await boxText(E.page)).includes('変更を申し出る'));
  await E.page.selectOption('#ddDay', DAY);
  const tx = await waitFor(async () => { const x = await boxText(E.page); return x.includes('承認待ち') ? x : null; });
  t('現場の端末＋事務所のアカウント: 「承認して反映」「却下」を出さず、事務所PCで行うと書く',
    !!tx && (await E.page.locator('#dcrDayBox button', { hasText: /承認して反映|却下|もう一度反映/ }).count()) === 0 && tx.includes('承認・却下は事務所PCで行います'), tx);
  t('現場の端末＋事務所のアカウント: 承認の口を呼ばない', E.st.decides.length === 0);

  /* ほかの端末で承認された分（この端末の週間計画は古いまま）→ 一覧を読み直した時に週間計画を取り直す */
  const q = shared.reqs[r2];
  const before = E.st.kvGets;
  q.status = 'approved'; q.dec_who = 'test-office'; q.dec_at = '2026-12-07T03:00:00Z';
  const rr = kvShared.data.residents.find((x) => String(x.id) === q.res);
  rr.dcrDay = [{ d: q.d, k: q.kind, rq: q.id }].concat((rr.dcrDay || []).filter((x) => x.d !== q.d)); kvShared.rev += 1; q.applied = kvShared.rev;
  await E.page.locator('#dcrDayBox button', { hasText: '一覧を読み直す' }).click();
  const got = await waitFor(() => E.st.kvGets > before);
  t('ほかの端末で承認された分は、一覧を読んだ時に週間計画を取り直す', !!got, { before, after: E.st.kvGets });
  const two = await waitFor(async () => { const x = await boxText(E.page); return (x.match(/来ない/g) || []).length >= 2 ? x : null; });
  t('取り直した後、この日の通所の表で2人目も「来ない」になる', !!two, await boxText(E.page));

  /* 同じ方・同じ日に後から別の承認 → 前の承認に「載っていません」を出さない */
  shared.reqs.push({ id: '00000000-0000-4000-8000-0000000000f3', k: 'x-3', d: DAY, res: first.res, kind: 'time', s: '10:00', e: '15:00', b: false, note: '',
    status: 'approved', req_who: 'test-field', req_at: '2026-12-07T01:00:00Z', dec_who: 'test-office', dec_at: '2026-12-07T04:00:00Z', by: 'field' });
  const r0 = kvShared.data.residents.find((x) => String(x.id) === first.res);
  r0.dcrDay = [{ d: DAY, k: 'time', s: '10:00', e: '15:00', rq: '00000000-0000-4000-8000-0000000000f3' }].concat((r0.dcrDay || []).filter((x) => x.d !== DAY));
  kvShared.rev += 1; shared.reqs[shared.reqs.length - 1].applied = kvShared.rev;
  await E.page.locator('#dcrDayBox button', { hasText: '一覧を読み直す' }).click();
  const sup = await waitFor(async () => { const x = await boxText(E.page); return x.includes('後から承認した申し出に置き換わりました') ? x : null; });
  t('置き換わった承認には「置き換わりました」と出し、「載っていません」は出さない', !!sup && !sup.includes('載っていません'), await boxText(E.page));
  t('現場の端末＋事務所のアカウント: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

/* 8: 差分審査の指摘（2026-12-07）: 送れなかったように見えた後に日付だけ変えて送ると、前の日の印を使い回さず、新しい日の申し出を作る */
{
  const n0 = shared.reqs.length;
  const E = await run({ device: 'field', role: 'field', kv: kvShared, failAdd: 1 });
  await waitFor(async () => (await boxText(E.page)).includes('変更を申し出る'));
  const d2 = new Date(DAY + 'T00:00:00Z'); d2.setUTCDate(d2.getUTCDate() + 7);
  const DAY2 = d2.toISOString().slice(0, 10);
  await E.page.selectOption('#ddDay', DAY2);
  await waitFor(async () => (await E.page.locator('#ddRes option').count()) > 1);
  const o2 = await E.page.locator('#ddRes option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
  await E.page.selectOption('#ddRes', o2[o2.length - 1]);
  await E.page.click('.dd-send');
  await waitFor(() => E.st.adds.length > 0);
  await waitFor(async () => !(await E.page.locator('.dd-send').isDisabled()));
  const d3 = new Date(DAY2 + 'T00:00:00Z'); d3.setUTCDate(d3.getUTCDate() + 7);
  const DAY3 = d3.toISOString().slice(0, 10);
  const has3 = await E.page.locator('#ddDay option[value="' + DAY3 + '"]').count();
  await E.page.selectOption('#ddDay', has3 ? DAY3 : DAY);   // 同じ曜日（DAY・DAY2・DAY3 は7日ずつ）
  /* 利用者は選び直さない（同じ曜日なので同じ方が候補に残る・選び直すと印はそこで作り直される） */
  t('現場: 日付を変えても選んだ方はそのまま', (await E.page.inputValue('#ddRes')) === o2[o2.length - 1]);
  await E.page.click('.dd-send');
  const two = await waitFor(() => E.st.adds.length > 1);
  t('現場: 日付だけ変えて送り直すと新しい印で送り、新しい日の申し出ができる',
    !!two && E.st.adds[1].p.k !== E.st.adds[0].p.k && E.st.adds[1].p.d !== E.st.adds[0].p.d && shared.reqs.length === n0 + 2,
    { adds: E.st.adds.map((a) => [a.p.k, a.p.d]), n: shared.reqs.length - n0 });
  t('現場: 画面の例外 0（日付を変えて送り直す）', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
  shared.reqs.splice(n0);
}

/* 9: 数え方は送迎表と同じ（2026-12-23）: 入院中の方は人数に入れない・その日までに予約の計画へ切り替わる方はその計画の曜日で数える */
{
  const db = F.careDb(), rs = db.residents;
  rs.forEach((r) => { r.hospitalized = false; });
  rs[0].hospitalized = true;                                                          // 月曜に予定があるが入院中
  rs[1].nextPlans = [{ id: 'np1', from: DAY, events: rs[1].events.filter((e) => e.dayOfWeek !== 0) }];   // その日から月曜の通所をやめる
  rs[4].nextPlans = [{ id: 'np1', from: DAY, events: [Object.assign({}, rs[2].events[0], { id: 'n5' })] }]; // その日から月曜の通所を足す
  const E = await run({ device: 'office', role: 'office', kv: { rev: 3, data: db } });
  await waitFor(async () => (await boxText(E.page)).includes('変更を申し出る'));
  await E.page.selectOption('#ddDay', DAY);
  const tx = await waitFor(async () => { const x = await boxText(E.page); return x.includes('来る方') ? x : null; });
  const names = await E.page.evaluate(() => [...document.querySelectorAll('#dcrDayBox .dd-nm')].map((x) => x.textContent));
  t('数え方: 切り替わる方はその日の計画の曜日で出す（やめた方は出ず・足した方は出る）', !names.includes(rs[1].name) && names.includes(rs[4].name), names);
  t('数え方: 入院中の方は「入院中」と出し、来る方の人数に入れない', !!tx && /来る方 3名（入院中の 1名は外しています）/.test(tx) && tx.includes('入院中'), tx);
  t('数え方: 送迎表と同じ方になる', await E.page.evaluate(([d]) => {
    const v = window.DcrDayHost.dbView().residents, hosp = {}, people = {};
    v.forEach((r) => { if (r.hospitalized) hosp[String(r.id)] = true; people[String(r.id)] = { pick: true, drop: true }; });
    return window.DcrTrCalc.riders(v, d, { hosp, people }).pick.length;
  }, [DAY]) === 3);
  t('数え方: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

/* 10: ケアログで休み（2026-12-23・読むだけ） */
{
  const TODAY = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const dow = (new Date(TODAY + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const mk = () => {
    const db = F.careDb(), rs = db.residents;
    rs.forEach((r) => { r.hospitalized = false; r.dcrDay = []; });
    rs.slice(0, 4).forEach((r, i) => { r.events = [Object.assign({}, rs[2].events[0], { id: 'rx' + i, serviceType: 'daycare', dayOfWeek: dow, startTime: '09:30', endTime: '15:30' })]; });
    rs.slice(4).forEach((r) => { r.events = (r.events || []).filter((e) => e.serviceType !== 'daycare'); });
    rs[1].dcrDay = [{ d: TODAY, k: 'absent', rq: 'q1' }];
    rs[2].dcrDay = [{ d: TODAY, k: 'time', s: '13:00', e: '15:30', rq: 'q2' }];
    return db;
  };
  const ids = F.careDb().residents.map((r) => String(r.id));
  const list = { status: 200, body: { ok: true, on: true, rows: [ids[0], ids[1], ids[2]] } };
  const open = async (o) => {
    const E = await run({ kv: { rev: 3, data: mk() }, ...o });
    await waitFor(async () => (await boxText(E.page)).includes('来る方'));
    await waitFor(() => (E.st.restAsk || []).length > 0, 5000);
    await E.page.waitForTimeout(500);
    return E;
  };
  const marks = (E) => E.page.evaluate(() => [...document.querySelectorAll('#dcrDayBox .dd-tbl tbody tr')].filter((r) => r.querySelector('.dd-rest')).map((r) => r.querySelector('.dd-nm').textContent));
  {
    const E = await open({ device: 'office', role: 'office', rest: list });
    const names = await marks(E), tx = await boxText(E.page), rs = mk().residents;
    t('ケアログで休み: 休みの記録のある方に出す（時間の変更の方にも・承認済みの休みの方には出さない）', names.slice().sort().join() === [rs[0].name, rs[2].name].sort().join(), names);
    t('ケアログで休み: 人数は変えず、内数と実際に来る人数を添える', /来る方 3名（うち 2名はケアログで休みのため、来るのは 1名）/.test(tx) && tx.includes('週間計画は変わっていません'), tx);
    t('ケアログで休み: 送るのは今日の日付だけ', E.st.restAsk.every((b) => JSON.stringify(b) === JSON.stringify({ p_day: TODAY })), E.st.restAsk);
    t('ケアログで休み: 週間計画も申し出も書かない', E.st.puts.length === 0 && E.st.adds.length === 0 && E.st.decides.length === 0, E.st.sb);
    if (shots) await E.page.screenshot({ path: path.join(shots, 'dcr-day-rest.png'), fullPage: true });
    const wk = new Date(TODAY + 'T00:00:00Z'); wk.setUTCDate(wk.getUTCDate() + 7);
    await E.page.selectOption('#ddDay', wk.toISOString().slice(0, 10));
    t('ケアログで休み: 今日でない日には出さない', (await marks(E)).length === 0 && !(await boxText(E.page)).includes('ケアログで休み'));
    t('ケアログで休み: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
    await E.context.close();
  }
  for (const c of [
    { label: '口がまだ無い', rest: null, once: true },
    { label: '断られた', rest: { status: 403, body: { code: '42501', message: 'test' } }, again: true },   // ログインの切れ目で断られた後、開いたまま使い続けても読めるように
    { label: '旗が切', rest: { status: 200, body: { ok: true, on: false, rows: [] } } },
  ]) {
    const E = await open({ device: 'field', role: 'field', rest: c.rest });
    const asked = E.st.restAsk.length;
    await E.page.locator('#dcrDayBox button', { hasText: '一覧を読み直す' }).click();
    await E.page.waitForTimeout(700);
    const tx = await boxText(E.page);
    t('ケアログで休み（' + c.label + '）: 何も出さず、申し出の窓はそのまま使える', !/ケアログ/.test(tx) && tx.includes('変更を申し出る') && /来る方 3名/.test(tx), tx);
    if (c.once) t('ケアログで休み（' + c.label + '）: 読み直しても、もう聞かない', E.st.restAsk.length === 1, E.st.restAsk.length);
    if (c.again) t('ケアログで休み（' + c.label + '）: 読み直した時は、また聞く', asked >= 1 && E.st.restAsk.length === asked + 1, [asked, E.st.restAsk.length]);
    t('ケアログで休み（' + c.label + '）: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
    await E.context.close();
  }
  {
    const E = await open({ device: 'office', role: 'office', rest: { status: 500, body: { message: 'test' } } });
    const tx = await boxText(E.page);
    t('ケアログで休み（読めない）: 読めなかったと出し、申し出は止めない', tx.includes('ケアログの休みは読めませんでした') && tx.includes('変更を申し出る'), tx);
    await E.context.close();
  }
}

/* 4: ログインしていない端末・切り替える前の端末 */
for (const c of [
  { label: 'ログインしていない', role: null, flags: FLAGS_ON, want: 'ログインすると当日の変更を申し出られます' },
  { label: '切り替える前', role: 'office', flags: F.FLAGS_OFF, want: '週間計画が新しい保存先へ切り替わるまで' },
]) {
  const E = await run({ device: 'office', role: c.role, flags: c.flags });
  const ok = await waitFor(async () => (await boxText(E.page)).includes(c.want));
  t(c.label + ': 理由の文だけを出す', !!ok, await boxText(E.page));
  await E.page.waitForTimeout(800);
  t(c.label + ': 申し出の口を呼ばない', !E.st.sb.some((x) => /dcr_day_req_/.test(x)), E.st.sb);
  t(c.label + ': 申し出の窓を出さない', !(await boxText(E.page)).includes('申し出を送る'));
  t(c.label + ': 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

await browser.close();
srv.close && srv.close();
console.log(`\n当日の変更の通し試験: 合格 ${pass} / 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
