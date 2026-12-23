/* check/res_event_e2e.mjs — 「出来事を入れる」の窓と、各画面の「出来事から届いた変更」の帯の通し試験（2026-12-23 本人指示・統合 0249）
 *   node check/res_event_e2e.mjs [--shots <保存先>]
 *
 * 何を守るか:
 *   1. 入居者マスタで入院を入れても、入院の印・週間計画・デイ・貼り薬の値は1つも変わらない（保存の口を呼ばない）
 *   2. 各画面に帯が出て、［確定］で今ある保存の口が1回だけ呼ばれ、その後に記録が残る。［見送り］は記録だけ
 *   3. 共通 DB へ送る中身・住所・端末の控えに、出来事と氏名を一緒に残さない
 *   4. 現場の端末・ログインしていない端末・現場のアカウント・口が無い時（0249 の前）は、帯も入口も出ない
 *   5. 帯は印刷に出ない・画面のエラー 0
 *   6. 退院を入れると、入院のまだの分は不要になる・退院の確定で元へ戻る
 *   7. メニューの札は管理者だけ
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
const t = (n, c, i) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (i === undefined ? '' : '  → ' + JSON.stringify(i).slice(0, 500))); } };
const jst = (n = 0) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const RID = '1001', NAME = F.masterRecords()[0].name;

/* 共通 DB の出来事の表の偽物（0249 と同じ答えの形）。世界（world）ごとに1つ */
function world() {
  const w = { evs: [], marks: {}, seq: 0, master: F.createMaster(), kv: F.createKv({}), care: F.careDb(), reqs: [], patch: [], calls: [] };
  w.sup = (e) => w.evs.some((z) => z !== e && !z.void && z.rid === e.rid && (z.day > e.day || (z.day === e.day && z.id > e.id)));
  w.open = (e) => e.targets.filter((x) => !(w.marks[e.id] || {})[x] && !w.sup(e));
  w.answer = (n, a) => {
    if (n === 'res_event_add') {
      if (w.evs.some((e) => e.key === a.p_key)) return { ok: true, id: w.evs.find((e) => e.key === a.p_key).id, again: true };
      const e = { id: ++w.seq, rid: a.p_id, kind: a.p_kind, day: a.p_day, back: a.p_back, targets: a.p_targets, key: a.p_key }; w.evs.push(e); return { ok: true, id: e.id };
    }
    if (n === 'res_event_list') return { ok: true, ver: 1, today: jst(), rows: w.evs.filter((e) => !e.void).map((e) => ({ id: e.id, rid: e.rid, kind: e.kind, day: e.day, back: e.back, targets: e.targets, sup: w.sup(e), at: '2026-12-23T00:05:00Z', who: '職員甲', marks: w.marks[e.id] || {} })) };
    if (n === 'res_event_due') { const by = {}; let c = 0; w.evs.filter((e) => !e.void).forEach((e) => w.open(e).forEach((x) => { c++; by[x] = (by[x] || 0) + 1; })); return { ok: true, n: c, by }; }
    if (n === 'res_event_mark') { const m = (w.marks[a.p_event] = w.marks[a.p_event] || {}); if (a.p_state === 'undo') delete m[a.p_target]; else m[a.p_target] = { s: a.p_state, who: '職員甲', at: '2026-12-23T00:10:00Z' }; return { ok: true, at: '2026-12-23T00:10:00Z', who: '職員甲' }; }
    if (n === 'res_event_back') { w.evs.find((e) => e.id === a.p_event).back = a.p_back; return { ok: true }; }
    if (n === 'res_event_void') { w.evs.find((e) => e.id === a.p_event).void = true; return { ok: true }; }
    if (n === 'patch_mark_put') { w.patch.push(a); return { ok: true, written: true, today: jst(), prev: null }; }
    if (n === 'patch_due_list') return { ok: true, ver: 1, today: jst(), rows: [{ id: RID, tracked: true, miss: [], today: w.patch.length ? 'stop' : 'due', stopDay: w.patch.length ? jst() : null }] };
    if (n === 'dcr_day_req_list') return { ok: true, can_decide: true, rows: w.reqs };
    if (n === 'dcr_day_req_add') { const p = a.p, r = { id: '00000000-0000-4000-8000-' + String(w.reqs.length + 1).padStart(12, '0'), d: p.d, res: p.id, kind: p.kind, note: p.note, s: p.s || null, e: p.e || null, b: false, status: 'pending', superseded: false }; w.reqs.push(r); return { ok: true, id: r.id }; }
    if (n === 'dcr_day_req_decide') { const r = w.reqs.find((x) => x.id === a.p_id); w.reqs.forEach((z) => { if (z !== r && z.d === r.d && z.res === r.res) z.superseded = true; }); r.status = 'approved'; const p = w.care.residents.find((x) => x.id === r.res); p.dcrDay = [{ d: r.d, k: r.kind, s: r.s, e: r.e, rq: r.id }].concat((p.dcrDay || []).filter((x) => x.d !== r.d)); w.rev = (w.rev || 3) + 1; return { ok: true, rev: w.rev }; }
    if (n === 'kv_get') return { ok: true, rev: w.rev || 3, data: w.care, updatedAt: '' };
    if (n === 'kv_head') return { revs: { care_schedule_v2: w.rev || 3 } };
    if (n === 'kv_put') { w.care = typeof a.p_data === 'string' ? JSON.parse(a.p_data) : a.p_data; w.rev = (w.rev || 3) + 1; w.puts = (w.puts || 0) + 1; return { ok: true, rev: w.rev }; }
    return undefined;
  };
  return w;
}
const srv = await startServer(repoDir);
const browser = await chromium.launch();

async function open(w, file, o = {}) {
  const role = o.role === undefined ? 'office' : o.role, live = !!o.live;
  const flags = { supabase: { ...F.FLAGS_OFF.supabase, care_schedule_v2: live } };
  const ctx = await browser.newContext({ viewport: { width: o.width || 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  const s = F.storage(o.device || 'office'); s.su_backend_flags = JSON.stringify(flags);
  s.su_residents_common = JSON.stringify({ updatedAt: Date.now(), residents: F.masterRecords().map((r) => ({ masterId: String(r.id), name: r.name, kana: r.kana, room: r.room, active: true })) });
  if (!live) s.care_schedule_v2 = JSON.stringify(w.care);
  s.dcr_activeTab = 'sc-today';
  if (!role) delete s['sb-jhbernqawjrzqwrmqrih-auth-token'];
  await ctx.addInitScript((x) => { if (localStorage.getItem('__s')) return; for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v); localStorage.setItem('__s', '1'); }, s);
  const st = { sb: [], rpc: [], errors: [] }, base = F.supabase(st, role || 'office');
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  await ctx.route('**/*', (route) => {
    const req = route.request(), u = req.url();
    if (u.startsWith(srv.url + '/')) {
      if (/\/su-backend\.json(\?|$)/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(flags) });
      return route.continue();
    }
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
    if (u.startsWith(F.MASTER_URL)) {
      w.calls.push(b.action);
      let out = w.master.respond(b);
      if (b.action === 'setState' && w.pushFail) out = { ok: false, error: 'test' };
      else if (b.action === 'setState') out = { ok: true, hospitalized: !!b.hospitalized, hospitalizedAt: b.hospitalized ? jst() : '' };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(out) });
    }
    if (u.startsWith('https://script.google.com/')) { const r = typeof w.kv.respond === 'function' ? w.kv.respond(b) : { ok: false }; return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(r) }); }
    if (u.startsWith(F.SB + '/')) {
      const m = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(new URL(u).pathname);
      if (m && req.method() !== 'OPTIONS') {
        st.rpc.push([m[1], b]);
        if (m[1] === 'my_account' && role === 'admin') return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '{"role":"admin","mfa":true}' });
        if (/^res_event_/.test(m[1]) && o.noFn) return base(route);
        const a = w.answer(m[1], b);
        if (a !== undefined) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(a) });
      }
      return base(route);
    }
    return route.abort();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => st.errors.push(String(e && e.message).slice(0, 200)));
  p.on('dialog', (d) => d.accept());
  await p.goto(srv.url + '/' + file, { waitUntil: 'load' });
  return { ctx, p, st };
}
const band = (p) => p.locator('#suResEvent');
const shot = async (p, n, full) => { if (shots) await p.screenshot({ path: path.join(shots, n + '.png'), fullPage: !!full }); };
const vis = (l, ms = 15000) => l.waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
const press = async (p, target, what) => { await p.click(`.sue-row[data-target="${target}"] [data-act="${what}"]`); await p.waitForFunction(() => { const m = document.querySelector('.sue-msg,.rev-msg'); return m && m.textContent && !/変更しています|送っています/.test(m.textContent); }, null, { timeout: 15000 }); return p.locator('.sue-msg,.rev-msg').first().textContent(); };
const marks = (st) => st.rpc.filter((x) => x[0] === 'res_event_mark').map((x) => x[1].p_target + ':' + x[1].p_state).join();
const seedIn = (w, o) => w.answer('res_event_add', Object.assign({ p_id: RID, p_kind: 'in', p_day: jst(), p_back: null, p_key: 'k' + w.seq, p_targets: ['master', 'care_schedule', 'work_schedule', 'daycare', 'meal', 'patch', 'medwatch', 'weight', 'family', 'visit', 'accident'] }, o));

/* 画面ごとの場面（互いに別の世界なので同時に流す） */
const scenes = {
  async master() {
    const w = world(), { p, st, ctx } = await open(w, 'resident-master.html');
    t('入居者マスタ: 入口のボタンが出る（0件でも）', await vis(p.locator('#evOpen')));
    await p.click('#evOpen'); await vis(p.locator('#evWho'));
    t('入居者マスタ: 選ぶまで［入れる］は押せない', await p.locator('#evAdd').isDisabled());
    await p.selectOption('#evWho', RID); await p.check('#evKind-in'); await p.fill('#evBack', jst(5)); await p.locator('#evBack').blur();
    await shot(p, '1-入れる');
    await p.click('#evAdd'); await vis(p.locator('.sue-row[data-target="master"]'));
    t('入居者マスタ: 入れただけでは入院の印を変えない', !w.calls.includes('setState') && !w.master.get(RID).hospitalized && !st.rpc.some((x) => /put|mark|dcr_/.test(x[0]) && /res_event_mark|kv_put|patch_mark_put|dcr_day_req_add/.test(x[0])));
    const sent = st.rpc.find((x) => x[0] === 'res_event_add')[1];
    t('入居者マスタ: 送るのは番号・種類・日付・届け先だけ', Object.keys(sent).sort().join() === 'p_back,p_day,p_id,p_key,p_kind,p_targets' && sent.p_back === jst(5) && !JSON.stringify(st.rpc).includes(NAME), sent);
    await shot(p, '2-確定する分');
    let m = await press(p, 'master', 'done');
    t('入居者マスタ: 確定で入院の印が今ある口（setState）で1回だけ付き、記録が残る', w.calls.filter((x) => x === 'setState').length === 1 && w.master.get(RID).hospitalized === true && marks(st) === 'master:done', [m, marks(st)]);
    m = await press(p, 'meal', 'skip');
    t('入居者マスタ: 見送りは記録だけ', w.calls.filter((x) => x === 'setState').length === 1 && marks(st) === 'master:done,meal:skip', m);
    await p.click('#evTab-board'); await vis(p.locator('.rev-card'));
    const b = await p.locator('.rev-card').first().innerText();
    t('入居者マスタ: 状況に、まだの画面の数と決めた人が出る', /まだ確定していない画面 9/.test(b) && /職員甲/.test(b), b.slice(0, 300));
    await shot(p, '3-画面ごとの状況');
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
    t('入居者マスタ: iPhone の幅で窓が横にはみ出さない', await p.evaluate(() => { const x = document.querySelector('#mEvent .box'); return x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().right <= innerWidth + 1; }));
    await shot(p, '4-状況-iPhone'); await p.setViewportSize({ width: 1280, height: 900 });
    await p.locator('.rev-tbl tr[data-target="meal"] button').click(); await p.waitForFunction(() => /取り消しました/.test(document.querySelector('.rev-msg').textContent));
    t('入居者マスタ: 記録の取り消し', marks(st).endsWith('meal:undo'));
    const keep = await p.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + location.href);
    t('入居者マスタ: 出来事を端末・住所に残さない', !/res_event|"p_kind"|ev-[0-9a-z]+-/.test(keep));
    await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.getElementById('mEvent').classList.contains('on'));
    t('入居者マスタ: Esc で閉じ、入口に件数が出る', await p.waitForFunction(() => /未確定 \d+件/.test(document.getElementById('evOpen').textContent), null, { timeout: 8000 }).then(() => true, () => false));
    /* 詳細からも、その方を選んで開く */
    await p.evaluate((id) => openResident(id), Number(RID)); t('入居者マスタ: 詳細にもボタンが出る', await vis(p.locator('#evDetBtn')));
    await p.waitForFunction(() => curResident); await p.click('#evDetBtn'); await vis(p.locator('#evWho'));
    t('入居者マスタ: 詳細から開くと、その方と退院が選ばれている', await p.inputValue('#evWho') === RID && await p.isChecked('#evKind-out'));
    await p.click('#evAdd'); await vis(p.locator('.sue-row[data-target="master"]'));
    await press(p, 'master', 'done');
    t('入居者マスタ: 退院の確定で印が外れる', w.master.get(RID).hospitalized === false);
    await p.click('#evTab-board');
    t('入居者マスタ: 入院のまだの分は「不要」になる', /不要（後の出来事で）/.test(await p.locator('#evPane').innerText()));
    await p.evaluate(() => { localStorage.setItem('su_device_role', 'field'); window.dispatchEvent(new StorageEvent('storage', { key: 'su_device_role', newValue: 'field' })); });
    t('入居者マスタ: 用途が現場に変わると窓を捨てる', await p.waitForFunction(() => { const b = document.getElementById('evBody'); return !b || !b.textContent; }, null, { timeout: 15000 }).then(() => true, () => false));
    t('入居者マスタ: 画面のエラー 0', st.errors.length === 0, st.errors); await ctx.close();
  },
  /* 外泊と帰り（2026-12-23）: 入院の印・週間計画・貼り薬は1つも変わらず、デイの休みだけが入って戻る */
  async stay() {
    const w = world(), { p, st, ctx } = await open(w, 'resident-master.html');
    await vis(p.locator('#evOpen')); await p.click('#evOpen'); await vis(p.locator('#evWho'));
    await p.selectOption('#evWho', RID); await p.check('#evKind-stay_out'); await p.fill('#evBack', jst(9)); await p.locator('#evBack').blur();
    const pane = await p.locator('#evPane').innerText();
    t('外泊: 入院の印を付けないことが出て、届け先に入院の印・週間計画・体重が無い', /入院の印を付けません/.test(pane) && !/入院の印）：|週間計画：|体重管理：/.test(pane), pane);
    await shot(p, '11-外泊を入れる');
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
    t('外泊: iPhone の幅で窓が横にはみ出さない', await p.evaluate(() => { const x = document.querySelector('#mEvent .box'); return x.scrollWidth <= x.clientWidth + 1; }));
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.click('#evAdd'); await vis(p.locator('.sue-row[data-target="meal"]')); await shot(p, '12-外泊の確定する分');
    for (const x of ['work_schedule', 'meal', 'medwatch', 'family']) await press(p, x, 'done');
    t('外泊: 4つとも記録だけで、入院の印は変わらない', marks(st) === 'work_schedule:done,meal:done,medwatch:done,family:done' && !w.calls.includes('setState') && !w.master.get(RID).hospitalized, marks(st));
    t('外泊: 送る中身に氏名が無い・画面のエラー 0', !JSON.stringify(st.rpc).includes(NAME) && !st.errors.length, st.errors); await ctx.close();
    const c = await open(w, 'care-schedule.html', { live: true }); await c.p.waitForTimeout(3500);
    t('外泊: 週間計画には帯が出ず、入院中にもならない', await band(c.p).isHidden() && await c.p.evaluate((id) => !DB.residents.find((r) => String(r.masterId) === id).hospitalized, RID) && !w.care.residents[0].hospitalized && w.care.residents[0].events.length === 3); await c.ctx.close();
    const e0 = world(), z = await open(e0, 'care-schedule.html', { live: true }); await z.p.waitForTimeout(3500);
    t('外泊: 週間計画を開いた時の保存の回数は、出来事が無い時と同じ', (e0.puts || 0) === (w.puts || 0), [e0.puts, w.puts]); await z.ctx.close();
    const d = await open(w, 'daycare-roster.html', { live: true }); await vis(band(d.p)); await d.p.click('.sue-tgl');
    await d.p.waitForFunction(() => /通所の予定があります/.test(document.querySelector('.sue-now').textContent), null, { timeout: 15000 }).catch(() => 0); await shot(d.p, '13-外泊のデイ');
    const m = await press(d.p, 'daycare', 'done');
    t('外泊: デイの確定で、戻る日の前の日までの通所の日が休みになる', w.reqs.length >= 2 && w.reqs.every((r) => r.kind === 'absent' && r.status === 'approved' && r.d < jst(9) && r.note === '外泊（出来事から）') && marks(d.st) === 'daycare:done', [m, w.reqs]); await d.ctx.close();
    const q = await open(w, 'patch-calendar.html'); await vis(band(q.p)); await q.p.click('.sue-tgl'); await press(q.p, 'patch', 'done');
    t('外泊: 貼り薬は「やめた」を付けず、記録だけ', w.patch.length === 0 && marks(q.st) === 'patch:done'); await q.ctx.close();
    /* 戻る予定を延ばすと、デイの分だけもう一度出る。入院の印が付いている方には外泊を入れられない */
    const g = await open(w, 'resident-master.html'); await vis(g.p.locator('#evOpen')); await g.p.click('#evOpen'); await vis(g.p.locator('#evWho')); await g.p.click('#evTab-board');
    await g.p.fill('#evBk-1', jst(12)); await g.p.locator('#evBk-1').blur(); await g.p.click('text=日を変える'); await g.p.waitForFunction(() => /もう一度出した/.test(document.querySelector('.rev-msg').textContent), null, { timeout: 15000 }).catch(() => 0);
    t('外泊: 戻る予定を延ばすと、デイの記録だけ「まだ」に戻る', w.evs[0].back === jst(12) && marks(g.st) === 'daycare:undo', [w.evs[0].back, marks(g.st)]);
    await g.p.click('#evTab-add'); await g.p.evaluate((id) => { roster.find((r) => String(r.id) === id).hospitalized = true; }, '1002');
    const n0 = w.evs.length; await g.p.selectOption('#evWho', '1002'); await g.p.check('#evKind-stay_out'); await g.p.click('#evAdd'); await g.p.waitForFunction(() => /まだ入れていません/.test(document.querySelector('.rev-msg').textContent), null, { timeout: 15000 }).catch(() => 0);
    t('外泊: 入院の印が付いている方には入れられず、理由が出る', w.evs.length === n0 && /入院の印が付いている/.test(await g.p.locator('.rev-msg').first().textContent())); await shot(g.p, '14-入れられない'); await g.ctx.close();
    w.answer('res_event_add', { p_id: RID, p_kind: 'stay_back', p_day: jst(), p_back: null, p_key: 'sb', p_targets: ['daycare'] });
    const b = await open(w, 'daycare-roster.html', { live: true }); await vis(band(b.p)); await b.p.click('.sue-tgl');
    await b.p.waitForFunction(() => /外泊の休みのまま/.test(document.querySelector('.sue-now').textContent), null, { timeout: 15000 }).catch(() => 0);
    const m2 = await press(b.p, 'daycare', 'done');
    t('外泊: 帰りの確定で、いつもの時刻に戻る', w.care.residents[0].dcrDay.every((x) => x.k === 'time' && x.s === '09:30') && marks(b.st) === 'daycare:done', [m2, w.care.residents[0].dcrDay]);
    t('外泊: デイの画面のエラー 0', !d.st.errors.length && !b.st.errors.length); await b.ctx.close();
  },
  async care() {
    const w = world(); seedIn(w); w.care.residents[1].events = [];
    const { p, st, ctx } = await open(w, 'care-schedule.html', { live: true });
    t('週間計画: 帯に件数が出る', await vis(band(p)) && /1件/.test(await band(p).innerText()));
    t('週間計画: 開いただけでは保存しない', !w.puts && !marks(st));
    await p.click('.sue-tgl'); await p.waitForFunction(() => /予定どおり/.test(document.querySelector('.sue-now').textContent));
    await shot(p, '5-週間計画');
    const m = await press(p, 'care_schedule', 'done');
    const on = await p.evaluate((id) => DB.residents.find((r) => String(r.masterId) === id).hospitalized, RID);
    t('週間計画: 確定で入院中になり、予定は消えず、記録が残る', on === true && marks(st) === 'care_schedule:done' && await p.evaluate((id) => DB.residents.find((r) => String(r.masterId) === id).events.length, RID) >= 3, [m, on, marks(st)]);
    t('週間計画: 入居者マスタへも今ある道で送り、届いてから記録する', w.calls.filter((x) => x === 'setState').length === 1);
    await p.click('.sue-tgl'); t('週間計画: 0件になると帯が消える', await band(p).isHidden());
    t('週間計画: 画面のエラー 0', st.errors.length === 0, st.errors); await ctx.close();
    /* 入居者マスタへ送れない時は、記録しない・もう一度で送り直しだけ */
    const w2 = world(); seedIn(w2); w2.pushFail = true;
    const b = await open(w2, 'care-schedule.html', { live: true }); await vis(band(b.p));
    await b.p.click('.sue-later'); t('週間計画: ［あとで］で帯を隠せる', await band(b.p).isHidden());
    await b.p.reload({ waitUntil: 'load' }); await vis(band(b.p)); await b.p.click('.sue-tgl');
    const m1 = await press(b.p, 'care_schedule', 'done');
    t('週間計画: 入居者マスタへ送れなければ「確定」にしない', /確かめられません/.test(m1) && marks(b.st) === '', [m1, marks(b.st)]);
    w2.pushFail = false; const m2 = await press(b.p, 'care_schedule', 'done');
    t('週間計画: もう一度で送り直し、入院中のまま記録が残る', marks(b.st) === 'care_schedule:done' && await b.p.evaluate((id) => DB.residents.find((r) => String(r.masterId) === id).hospitalized === true, RID), m2);
    await b.ctx.close();
  },
  async dcr() {
    const w = world(); seedIn(w);
    const { p, st, ctx } = await open(w, 'daycare-roster.html', { live: true });
    await vis(band(p)); await p.click('.sue-tgl'); await p.waitForFunction(() => /通所の予定があります/.test(document.querySelector('.sue-now').textContent), null, { timeout: 15000 }).catch(() => 0);
    await shot(p, '6-デイ利用表');
    const m = await press(p, 'daycare', 'done');
    t('デイ利用表: 確定で14日先までの通所の日が休みになる', w.reqs.length >= 3 && w.reqs.every((r) => r.status === 'approved' && r.kind === 'absent') && marks(st) === 'daycare:done', [m, w.reqs.length, marks(st)]);
    t('デイ利用表: 送る中身に氏名が無い', !JSON.stringify(st.rpc.filter((x) => /^(dcr|res_event)/.test(x[0]))).includes(NAME));
    t('デイ利用表: 画面のエラー 0', st.errors.length === 0, st.errors); await ctx.close();
    /* 退院 */
    seedIn(w, { p_kind: 'out', p_key: 'o', p_targets: ['daycare'] });
    const b = await open(w, 'daycare-roster.html', { live: true });
    await vis(band(b.p)); await b.p.click('.sue-tgl'); await b.p.waitForFunction(() => /入院の休みのまま/.test(document.querySelector('.sue-now').textContent), null, { timeout: 15000 }).catch(() => 0);
    const m2 = await press(b.p, 'daycare', 'done');
    t('デイ利用表: 退院の確定で、いつもの時刻に戻る', w.care.residents[0].dcrDay.every((x) => x.k === 'time' && x.s === '09:30') && marks(b.st) === 'daycare:done', [m2, w.care.residents[0].dcrDay]);
    await b.ctx.close();
  },
  async patch() {
    const w = world(); seedIn(w);
    const { p, st, ctx } = await open(w, 'patch-calendar.html');
    t('貼り薬: 帯が出る', await vis(band(p))); await p.click('.sue-tgl'); await shot(p, '7-貼り薬');
    t('貼り薬: 名簿の氏名が出る', (await p.locator('.sue-who').innerText()).includes(NAME), await p.locator('.sue-who').innerText());
    const m = await press(p, 'patch', 'done');
    t('貼り薬: 確定で「やめた」の印を1回だけ付ける', w.patch.length === 1 && w.patch[0].p_state === 'stop' && w.patch[0].p_id === RID && marks(st) === 'patch:done', [m, w.patch]);
    await p.emulateMedia({ media: 'print' });
    t('貼り薬: 帯は印刷に出ない', await band(p).isHidden());
    t('貼り薬: 画面のエラー 0', st.errors.length === 0, st.errors); await ctx.close();
  },
  async weight() {
    const w = world(); seedIn(w); w.master.get(RID).hospitalized = true;
    const { p, st, ctx } = await open(w, 'weight-record.html');
    t('体重管理: 帯が出る', await vis(band(p)));
    await p.waitForFunction((id) => DB.residents.some((r) => String(r.masterId) === id), RID, { timeout: 20000 }).catch(() => 0);
    await p.evaluate((id) => { const r = DB.residents.find((x) => String(x.masterId) === id); if (r) r.hospitalized = true; }, RID);
    const has = () => p.evaluate((id) => isWeightTarget(DB.residents.find((x) => String(x.masterId) === id)), RID);
    t('体重管理: 確定するまでは対象のまま', await has() === true);
    await p.click('.sue-tgl'); await shot(p, '8-体重管理');
    const m = await press(p, 'weight', 'done');
    t('体重管理: 確定で量る対象から外れる・記録が残る', await p.waitForFunction((id) => !isWeightTarget(DB.residents.find((x) => String(x.masterId) === id)), RID, { timeout: 8000 }).then(() => true, () => false) && marks(st) === 'weight:done', m);
    t('体重管理: 入院の印が外れると、対象へ戻る', await p.evaluate((id) => { const r = DB.residents.find((x) => String(x.masterId) === id); r.hospitalized = false; return isWeightTarget(r); }, RID));
    t('体重管理: 画面のエラー 0', st.errors.length === 0, st.errors); await ctx.close();
  },
  async records() {
    for (const [f, x] of [['hospital-visit.html', 'visit'], ['accident-report.html', 'accident']]) {
      const w = world(); seedIn(w);
      const { p, st, ctx } = await open(w, f);
      t(f + ': 帯が出る', await vis(band(p))); await p.click('.sue-tgl');
      t(f + ': その方を開くリンクは番号だけ', await p.locator('.sue-link').getAttribute('href') === f + '?resident=' + RID);
      await shot(p, '9-' + x);
      await press(p, x, x === 'visit' ? 'done' : 'skip');
      t(f + ': 記録だけ残る', marks(st) === x + ':' + (x === 'visit' ? 'done' : 'skip'), marks(st)); await ctx.close();
    }
  },
  async closed() {
    const w = world(); seedIn(w);
    await Promise.all([['現場の端末', { device: 'field' }, true], ['ログインしていない端末', { role: null }, true], ['現場のアカウント', { role: 'field' }, true], ['口が無い時（0249 の前）', { noFn: true }, false]].flatMap(([n, o, none]) => ['resident-master.html', 'care-schedule.html', 'patch-calendar.html', 'weight-record.html', 'daycare-roster.html'].map(async (f) => {
      const { p, st, ctx } = await open(w, f, o); await p.waitForTimeout(3500);
      const seen = await p.evaluate(() => ['suResEvent', 'evOpen', 'evDetBtn'].some((id) => { const e = document.getElementById(id); return e && !e.hidden && e.offsetParent !== null; }));
      t(n + '・' + f + ': 帯も入口も出ない' + (none ? '・聞きに行かない' : ''), !seen && (!none || !st.rpc.some((x) => /^res_event_/.test(x[0]))), st.rpc.map((x) => x[0]).filter((x) => /res_event/.test(x))); await ctx.close();
    })));
  },
  async menu() {
    const w = world(); seedIn(w);
    for (const role of ['admin', 'office']) {
      const { p, st, ctx } = await open(w, 'index.html', { role });
      const on = await vis(p.locator('.evdue'), role === 'admin' ? 12000 : 4000);
      t('メニュー: 札は管理者だけ（' + role + '）', on === (role === 'admin') && st.rpc.some((x) => x[0] === 'res_event_due') === (role === 'admin') && (!on || (await p.locator('.evdue').innerText()) === '出来事の未確定11件'));
      if (on) await shot(p, '10-メニュー'); await ctx.close();
    }
  }
};
try {
  const only = args.only ? String(args.only).split(',') : Object.keys(scenes);
  await Promise.all(only.map(async (k) => { try { await scenes[k](); } catch (e) { t(k + ' の場面が最後まで進む', false, String(e && e.message).slice(0, 400)); } }));
} finally { await browser.close(); srv.close && srv.close(); }
console.log('\n出来事の窓と帯の通し: 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
