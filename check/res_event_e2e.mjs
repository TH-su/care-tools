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
 *   8. 退去・ご逝去は、確かめの窓の後に、編集画面と同じ口（saveResident・更新時刻の照合つき）で在籍と日付だけを変え、ほかの項目を1つも落とさない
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
  w.sup = (e) => e.kind !== 'care_change' && w.evs.some((z) => z !== e && !z.void && z.kind !== 'care_change' && z.rid === e.rid && (z.day > e.day || (z.day === e.day && z.id > e.id)));
  w.open = (e) => e.targets.filter((x) => !(w.marks[e.id] || {})[x] && !w.sup(e));
  w.answer = (n, a) => {
    if (n === 'res_event_add') {
      if (w.evs.some((e) => e.key === a.p_key)) return { ok: true, id: w.evs.find((e) => e.key === a.p_key).id, again: true };
      const e = { id: ++w.seq, rid: a.p_id, kind: a.p_kind, day: a.p_day, back: a.p_back, targets: a.p_targets, key: a.p_key }; w.evs.push(e); return { ok: true, id: e.id };
    }
    if (n === 'res_event_list') return { ok: true, ver: 1, today: jst(), rows: w.evs.filter((e) => !e.void).map((e) => ({ id: e.id, rid: e.rid, kind: e.kind, day: e.day, back: e.back, targets: e.targets, sup: w.sup(e), at: '2026-12-23T00:05:00Z', who: '職員甲', marks: w.marks[e.id] || {} })) };
    if (n === 'res_event_due') { const by = {}; let c = 0; w.evs.filter((e) => !e.void).forEach((e) => w.open(e).forEach((x) => { c++; by[x] = (by[x] || 0) + 1; })); return { ok: true, n: c, by }; }
    if (n === 'res_event_mark' && w.mgrFail && a.p_target === 'care_mgr') return { ok: false, error: 'test' };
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
    if (n === 'kv_put' && w.putFail) return { ok: false, error: 'test' };
    if (n === 'kv_put') { w.care = typeof a.p_data === 'string' ? JSON.parse(a.p_data) : a.p_data; w.rev = (w.rev || 3) + 1; w.puts = (w.puts || 0) + 1; return { ok: true, rev: w.rev }; }
    return undefined;
  };
  return w;
}
const srv = await startServer(repoDir);
/* 外向きの道は、つながらない中継へ向けて閉じる（すり替えをすり抜けた通信も、本番へは届かない） */
const browser = await chromium.launch({ proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1,localhost' } });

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
  await ctx.route('**/*', async (route) => {
    const req = route.request(), u = req.url();
    if (u.startsWith(srv.url + '/')) {
      if (/\/su-backend\.json(\?|$)/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(flags) });
      return route.continue();
    }
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
    if (u.startsWith(F.MASTER_URL)) {
      w.calls.push(b.action);
      if (w.slow && !/^(save|set)/.test(b.action || '')) await new Promise((x) => setTimeout(x, w.slow));   // 入居者マスタの読み取りが一覧より遅い時
      if (b.action === 'saveResident' && w.conflictOnce) { w.conflictOnce = false; const r = w.master.recs.get(String(b.record.id)); r.updatedAt = new Date(Date.now() - 5000).toISOString(); }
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
  /* 退去・ご逝去（2026-12-23） */
  async gone() {
    const w = world(), rec0 = w.master.recs.get(RID); rec0.zzUnknown = { a: [1] }; rec0.medsHistory = [{ at: 'x' }]; rec0.hospitalized = true;
    const before = JSON.parse(JSON.stringify(rec0));
    const { p, st, ctx } = await open(w, 'resident-master.html');
    const bodies = []; p.on('request', (r) => { if (r.url().startsWith(F.MASTER_URL)) { const b = JSON.parse(r.postData() || '{}'); if (b.action === 'saveResident') bodies.push(b); } });
    await vis(p.locator('#evOpen')); await p.click('#evOpen'); await vis(p.locator('#evWho'));
    await p.selectOption('#evWho', RID); await p.check('#evKind-death'); await p.fill('#evDay', jst(1)); await p.locator('#evDay').blur(); await p.click('#evAdd');
    t('ご逝去: 先の日付では入れられない', /今日までの日/.test(await p.locator('.rev-msg').first().textContent()) && !w.evs.length);
    await p.check('#evKind-leave'); await p.fill('#evDay', jst()); await p.locator('#evDay').blur(); await shot(p, '15-退去を入れる');
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
    t('退去: iPhone の幅で窓が横にはみ出さない', await p.evaluate(() => { const x = document.querySelector('#mEvent .box'); return x.scrollWidth <= x.clientWidth + 1; }));
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.click('#evAdd'); await vis(p.locator('.sue-row[data-target="master"]'));
    t('退去: 入れただけでは在籍のまま・保存しない', w.master.get(RID).active !== false && !bodies.length);
    await p.waitForFunction(() => /在籍です/.test(document.querySelector('.sue-row[data-target="master"] .sue-now').textContent), null, { timeout: 15000 }).catch(() => 0); await shot(p, '16-退去の確定する分');
    /* 確かめの窓: やめると何も変わらない */
    await p.click('.sue-row[data-target="master"] [data-act="done"]');
    const dlg = p.locator('dialog[open],[role="alertdialog"],[role="dialog"]').filter({ hasText: '退去にしますか' }).first();
    const own = await vis(dlg, 3000);
    t('退去: 確かめの窓に、まだの受診連絡が出る', own && /まだ決めていない画面があります: 受診連絡\n/.test(await dlg.innerText()), own); await shot(p, '17-確かめ');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    t('退去: やめると何も変わらない', !bodies.length && w.master.get(RID).active !== false && !marks(st) && await p.locator('#mEvent.on').count() === 1);
    /* 読んでから書くまでの間に、ほかの端末が保存した時 */
    const yes = async () => { const m0 = await p.locator('.rev-msg').first().textContent(); await p.click('.sue-row[data-target="master"] [data-act="done"]'); await vis(dlg, 5000); await p.waitForTimeout(450); /* 開いてすぐの押下は受けない守り（su-dialog.js） */ await p.click('dialog[open] .sud-btn.pri'); await p.waitForFunction((x) => { const m = document.querySelector('.rev-msg'); return m && m.textContent && m.textContent !== x && !/変更しています/.test(m.textContent); }, m0, { timeout: 15000 }); return p.locator('.rev-msg').first().textContent(); };
    w.conflictOnce = true; let m = await yes();
    t('退去: ほかの端末の保存とぶつかったら、何も変えず記録しない', /先に保存/.test(m) && w.master.get(RID).active !== false && !marks(st), m);
    m = await yes(); const after = w.master.get(RID), b = bodies[bodies.length - 1];
    t('退去: 在籍と退去日が変わり、記録が残る', after.active === false && after.dischargeDate === jst() && !after.deathDate && marks(st) === 'master:done', [m, after.active, after.dischargeDate]);
    const skip = ['active', 'dischargeDate', 'updatedAt', 'updatedBy', 'updatedByAt', 'medsHistory'], lost = Object.keys(before).filter((k) => !skip.includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    t('退去: ほかの項目は1つも変わらない・落ちない', !lost.length && after.hospitalized === true, lost);
    t('退去: 送る中身に入院の3項目と変更履歴が無く、更新時刻を添える', b.baseUpdatedAt && ['hospitalized', 'hospitalizedAt', 'stateLog', 'medsHistory'].every((k) => !(k in b.record)));
    t('退去: 入院の印の口は呼ばない・共通 DB へ氏名を送らない', !w.calls.includes('setState') && !JSON.stringify(st.rpc).includes(NAME));
    t('退去: 共有名簿も退去になる', await p.evaluate((id) => { const r = JSON.parse(localStorage.getItem('su_residents_common')).residents.find((x) => String(x.masterId) === id); return r && r.active === false && !!r.dischargeDate; }, RID));
    await p.click('#evTab-board'); await vis(p.locator('.rev-card')); await shot(p, '18-退去の状況');
    t('退去: 状況に氏名が出て、「在籍に戻っています」は出ない', (await p.locator('.rev-card').first().innerText()).includes(NAME) && !/在籍に戻って/.test(await p.locator('#evPane').innerText()));
    await p.click('#evTab-add'); t('退去: 退去にした方は「入れる」に出ない', await p.locator(`#evWho option[value="${RID}"]`).count() === 0);
    /* ご逝去: 退去日も同じ日 */
    await p.selectOption('#evWho', '1002'); await p.check('#evKind-death'); await p.click('#evAdd'); await vis(p.locator('.sue-row[data-target="master"]').first()); await p.waitForTimeout(500);
    await shot(p, '19-ご逝去の確定する分'); const d0 = bodies.length; await yes();
    t('ご逝去: ご逝去日と退去日が入り、在籍が退去になる', bodies.length === d0 + 1 && w.master.get('1002').active === false && w.master.get('1002').deathDate === jst() && w.master.get('1002').dischargeDate === jst(), w.master.get('1002').deathDate);
    t('退去・ご逝去: 画面のエラー 0', !st.errors.length, st.errors); await ctx.close();
    /* 週間計画: 名簿を読んで退去の扱いになってから確定できる・予定は消えない */
    const c = await open(w, 'care-schedule.html', { live: true }); await vis(band(c.p)); await c.p.waitForTimeout(1500); await c.p.click('.sue-tgl');
    t('退去: 名簿がまだ在籍の間は、週間計画の［確定］を押せず理由が出る', await c.p.locator('.sue-row[data-ev="1"] [data-act="done"]').isDisabled() && /先に入居者マスタ/.test(await band(c.p).innerText()));
    await c.p.evaluate((id) => mergeCommonSchedule({ residents: [{ masterId: id, name: '', active: false }] }), RID);
    t('退去: 名簿から退去が届くと、帯が描き直されて［確定］を押せる', await c.p.waitForFunction(() => { const b = document.querySelector('.sue-row[data-ev="1"] [data-act="done"]'); return b && !b.disabled; }, null, { timeout: 5000 }).then(() => true, () => false));
    const ne = await c.p.evaluate((id) => DB.residents.find((r) => String(r.masterId) === id).events.length, RID);
    const r1 = c.p.locator('.sue-row[data-ev="1"]'); await c.p.waitForTimeout(500); await shot(c.p, '20-退去の週間計画'); const p0 = w.puts || 0; w.putFail = true;
    const say = async () => { await r1.locator('[data-act="done"]').click(); await c.p.waitForFunction(() => { const m = document.querySelector('.sue-msg'); return !m || (m.textContent && !/変更しています/.test(m.textContent)); }, null, { timeout: 30000 }); return c.p.locator('.sue-msg').first().textContent().catch(() => ''); };
    const g1 = await say(); t('退去: 週間計画を送れなければ「確定」にしない', /確かめられません/.test(g1) && !marks(c.st), g1);
    w.putFail = false; await c.p.waitForTimeout(300); const g2 = await say();
    t('退去: 週間計画の確定で、退去の扱いが共通の保存先（デイ・厨房が見る所）へ届く', (w.puts || 0) > p0 && w.care.residents.find((r) => String(r.masterId) === RID).movedOut === true, [g2, w.puts]);
    t('退去: 週間計画の予定は消えず、記録が残る', marks(c.st) === 'care_schedule:done' && ne === 3 && await c.p.evaluate((id) => DB.residents.find((r) => String(r.masterId) === id).events.length, RID) === 3 && !w.calls.includes('setState'), [marks(c.st), ne]); await c.ctx.close();
    /* 受診連絡・貼り薬・デイ・事故報告書: 記録だけ */
    for (const [f, x, live] of [['hospital-visit.html', 'visit'], ['patch-calendar.html', 'patch'], ['daycare-roster.html', 'daycare', true], ['accident-report.html', 'accident']]) {
      const q = await open(w, f, { live: !!live }); await vis(band(q.p)); await q.p.click('.sue-tgl'); await q.p.waitForTimeout(400); await shot(q.p, '21-' + x);
      const n0 = w.reqs.length, k = w.patch.length; await q.p.locator('.sue-row [data-act="done"]').first().click(); await q.p.waitForTimeout(1200);
      t('退去・ご逝去: ' + f + ' は記録だけ', marks(q.st) === x + ':done' && w.reqs.length === n0 && w.patch.length === k && !q.st.errors.length, [marks(q.st), q.st.errors, await band(q.p).innerText()]); await q.ctx.close();
    }
  },
  async level() {
    const w = world(), D = jst(-20), rec0 = w.master.recs.get(RID);
    Object.assign(rec0, { careLevel: '要介護2', careCertStart: '2026-01-01', careCertEnd: '2028-12-31', certDate: '2025-12-20', careLevelHistory: [{ value: '要介護1', certStart: '2024-01-01', certEnd: '2025-12-31', note: '手' }], zzUnknown: { a: [1] }, hospitalized: true });
    const before = JSON.parse(JSON.stringify(rec0));
    const { p, st, ctx } = await open(w, 'resident-master.html');
    const bodies = []; p.on('request', (r) => { if (r.url().startsWith(F.MASTER_URL)) { const b = JSON.parse(r.postData() || '{}'); if (b.action === 'saveResident') bodies.push(b); } });
    await vis(p.locator('#evOpen')); await p.click('#evOpen'); await vis(p.locator('#evWho'));
    await p.selectOption('#evWho', RID); await p.check('#evKind-care_change'); await p.fill('#evDay', D); await p.locator('#evDay').blur(); await shot(p, '30-区分変更を入れる');
    t('区分変更: 日の欄の名前が変わる・入院の印の文は出ない', /新しい認定期間の開始の日/.test(await p.locator('#evPane').innerText()) && !/入院の印/.test(await p.locator('#evPane').innerText()));
    await p.click('#evAdd'); const row = p.locator('.sue-row[data-target="care_level"]'); await vis(row); await p.waitForTimeout(500);
    t('区分変更: 入れただけでは何も保存しない・共通 DB へ介護度と氏名を送らない', !bodies.length && !/要介護|架空/.test(JSON.stringify(st.rpc)), st.rpc.slice(-2));
    t('区分変更: 今の介護度と、入れる欄が3つ出る', /要介護2/.test(await row.locator('.sue-now').innerText()) && await row.locator('.rev-form select:visible, .rev-form input:visible').count() === 3); await shot(p, '31-区分変更の確定する分');
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
    t('区分変更: iPhone の幅で窓が横にはみ出さない', await p.evaluate(() => { const x = document.querySelector('#mEvent .box'); return x.scrollWidth <= x.clientWidth + 1; })); await shot(p, '32-区分変更のiPhone');
    await p.setViewportSize({ width: 1280, height: 900 });
    await row.locator('[data-act="done"]').click(); await p.waitForTimeout(200);
    t('区分変更: 介護度を選ばずに確定すると止まる', /新しい介護度を選んで/.test(await p.locator('.rev-msg').first().textContent()) && !bodies.length && !marks(st));
    await row.locator('select').selectOption('要介護3'); await row.locator('input').nth(0).fill('2027-12-31'); await row.locator('input').nth(1).fill(jst(-1));
    const dlg = p.locator('dialog[open]').filter({ hasText: 'この内容で保存しますか' }).first();
    await row.locator('[data-act="done"]').click(); const own = await vis(dlg, 3000);
    t('区分変更: 確かめの窓に今と新しい介護度が並ぶ', own && /今: 要介護2[^]*新: 要介護3/.test(await dlg.innerText()));
    t('区分変更: 前の期間より先に終わる時の注意が、受け口の数え方（統合 0253・期間の外は今の介護度で数えて知らせる）と同じ', /前の期間（2028-12-31まで）より先に終わります。[^\n]*「認定の期間の外の日」の知らせが出て、この新しい介護度のまま数えます/.test(await dlg.innerText()) && !/前の介護度で数え/.test(await dlg.innerText()));
    t('区分変更: 要介護どうしなら、担当は一緒に見送りにすると窓に出る', /担当の事業所の種類は変わらないので、「担当（居宅・地域包括）」は一緒に「見送り」にします/.test(await dlg.innerText()) && !/引き継ぎを確かめてください/.test(await dlg.innerText())); await shot(p, '33-区分変更の確かめ');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    t('区分変更: やめると何も変わらず、入れた値は残る', !bodies.length && await row.locator('select').inputValue() === '要介護3');
    const yes = async () => { const m0 = await p.locator('.rev-msg').first().textContent(); await row.locator('[data-act="done"]').click(); await vis(dlg, 5000); await p.waitForTimeout(450); await p.click('dialog[open] .sud-btn.pri'); await p.waitForFunction((x) => { const m = document.querySelector('.rev-msg'); return m && m.textContent && m.textContent !== x && !/変更しています/.test(m.textContent); }, m0, { timeout: 30000 }).catch(() => 0); return p.locator('.rev-msg').first().textContent(); };
    await p.click('#evClose'); const cq = p.locator('dialog[open]').filter({ hasText: 'まだ確定していない介護度' }).first(); const asked = await vis(cq, 3000); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    t('区分変更: 入れた値を残したまま閉じようとすると確かめる', asked && await p.locator('#mEvent.on').count() === 1);
    w.conflictOnce = true; let m = await yes(); await p.waitForTimeout(300);
    t('区分変更: ほかの端末の保存とぶつかったら、何も変えず入れた値を残す', /先に保存/.test(m) && w.master.get(RID).careLevel === '要介護2' && !marks(st) && await row.locator('select').inputValue() === '要介護3', m);
    m = await yes(); const a = w.master.get(RID), h = a.careLevelHistory;
    t('区分変更: 介護度・認定期間・認定日が変わり、記録が残る', a.careLevel === '要介護3' && a.careCertStart === D && a.careCertEnd === '2027-12-31' && a.certDate === jst(-1) && marks(st) === 'care_level:done,care_mgr:skip', [m, a.careLevel, a.careCertStart]);
    t('区分変更: 前の分が履歴の先頭に1件だけ足され、前からの履歴は残る', h.length === 2 && h[0].value === '要介護2' && h[0].certStart === '2026-01-01' && h[0].certEnd === '2028-12-31' && h[0].note === '区分変更（自動記録）' && h[1].note === '手', h);
    const skip = ['careLevel', 'careCertStart', 'careCertEnd', 'certDate', 'careLevelHistory', 'updatedAt', 'updatedBy', 'updatedByAt'], lost = Object.keys(before).filter((k) => !skip.includes(k) && JSON.stringify(before[k]) !== JSON.stringify(a[k]));
    t('区分変更: ほかの項目は1つも変わらない・在籍のまま', !lost.length && a.active !== false, lost);
    t('区分変更: 共有名簿の介護度も変わる', await p.evaluate((id) => JSON.parse(localStorage.getItem('su_residents_common')).residents.find((x) => String(x.masterId) === id).careLevel, RID) === '要介護3');
    await p.click('#evTab-board'); await vis(p.locator('.rev-card')); await shot(p, '34-区分変更の状況');
    t('区分変更: 入院中の方でも、入院の印の警告は出ない', !/⚠/.test(await p.locator('#evPane').innerText()));
    /* もう編集画面で入れてある方は、入れる欄を出さず記録だけ */
    const r2 = w.master.recs.get('1002'); Object.assign(r2, { careLevel: '要介護4', careCertStart: D, careCertEnd: '2027-12-31' }); const n0 = bodies.length;
    await p.click('#evTab-add'); await p.selectOption('#evWho', '1002'); await p.check('#evKind-care_change'); await p.fill('#evDay', D); await p.locator('#evDay').blur(); await p.click('#evAdd');
    const row2 = p.locator('.sue-row[data-ev="2"][data-target="care_level"]'); await vis(row2); await p.waitForTimeout(600);
    t('区分変更: もう入っている方には入れる欄を出さない', await row2.locator('.rev-form select:visible').count() === 0 && /被保険者証と同じか/.test(await row2.innerText()));
    await row2.locator('[data-act="done"]').click(); await p.waitForTimeout(1200);
    t('区分変更: その［確定］は記録だけ', bodies.length === n0 && marks(st) === 'care_level:done,care_mgr:skip,care_level:done' && w.master.get('1002').careLevel === '要介護4', marks(st));
    /* 窓に出した値と、保存する値が同じ: 履歴から埋まった欄のまま押し、窓の間にほかの端末が履歴を直した時 */
    const r3 = w.master.recs.get('1003'); Object.assign(r3, { careLevel: '要介護2', careCertStart: '2026-01-01', careCertEnd: '2027-06-30', careLevelHistory: [{ value: '要介護3', certStart: D, certEnd: '2027-12-31' }] });
    await p.click('#evTab-add'); await p.selectOption('#evWho', '1003'); await p.check('#evKind-care_change'); await p.fill('#evDay', D); await p.locator('#evDay').blur(); await p.click('#evAdd');
    const row3 = p.locator('.sue-row[data-ev="3"][data-target="care_level"]'); await vis(row3); await p.waitForTimeout(600);
    t('区分変更: 履歴に先に入れた期間が、欄の最初の値になる', await row3.locator('select').inputValue() === '要介護3');
    await row3.locator('[data-act="done"]').click(); await vis(dlg, 3000); r3.careLevelHistory[0].value = '要介護5'; await p.waitForTimeout(450); await p.click('dialog[open] .sud-btn.pri'); await p.waitForTimeout(1800);
    t('区分変更: 確かめの窓に出した介護度のまま保存する', w.master.get('1003').careLevel === '要介護3', w.master.get('1003').careLevel);
    t('区分変更: 画面のエラー 0', !st.errors.length, st.errors); await ctx.close();
    /* 週間計画: 入居者マスタを決めるまで押せない・押しても予定と介護度を変えない */
    w.marks[2] = {}; const c = await open(w, 'care-schedule.html', { live: true }); await vis(band(c.p)); await c.p.waitForTimeout(1500); await c.p.click('.sue-tgl');
    t('区分変更: 入居者マスタがまだの方は、週間計画の［確定］を押せない', await c.p.locator('.sue-row[data-ev="2"] [data-act="done"]').isDisabled());
    const snap = () => c.p.evaluate((id) => { const r = DB.residents.find((x) => String(x.masterId) === id); return JSON.stringify([r.events, r.careLevel, r.hospitalized]); }, RID);
    const s0 = await snap(), p0 = w.puts || 0; await shot(c.p, '35-区分変更の週間計画'); await c.p.locator('.sue-row[data-ev="1"] [data-act="done"]').click(); await c.p.waitForTimeout(1500);
    t('区分変更: 週間計画の確定は記録だけ（予定・介護度・保存・入院の印に触れない）', marks(c.st) === 'cs_level:done' && await snap() === s0 && (w.puts || 0) === p0 && !w.calls.includes('setState') && !c.st.errors.length, [marks(c.st), c.st.errors, w.puts]); await c.ctx.close();
  },
  /* 区分変更で、要介護と要支援をまたぐ時の担当の引き継ぎ */
  async mgr() {
    const w = world(), D = jst(-20), set = (id, lv) => Object.assign(w.master.recs.get(id), { careLevel: lv, careCertStart: '2026-01-01', careCertEnd: '2026-12-31', careLevelHistory: [], careOffice: '架空包括' });
    set(RID, '要支援2'); set('1002', '要介護2'); set('1003', '要介護2'); set('1004', '要介護1');
    const { p, st, ctx } = await open(w, 'resident-master.html');
    const saves = []; p.on('request', (r) => { if (r.url().startsWith(F.MASTER_URL)) { const b = JSON.parse(r.postData() || '{}'); if (b.action === 'saveResident') saves.push(b); } });
    await vis(p.locator('#evOpen')); await p.click('#evOpen'); await vis(p.locator('#evWho'));
    const dlg = p.locator('dialog[open]').filter({ hasText: 'この内容で保存しますか' }).first(), msg = () => p.locator('.rev-msg').first().textContent();
    const at = (n, x) => p.locator('.sue-row[data-ev="' + n + '"][data-target="' + x + '"]');
    const add = async (n, id, lv) => {
      if (n > 1) await p.click('#evTab-add'); await p.selectOption('#evWho', id); await p.check('#evKind-care_change'); await p.fill('#evDay', D); await p.locator('#evDay').blur();
      if (n === 1) t('担当: 入れる前の一覧に、担当の行が出る', /担当（居宅・地域包括）：要介護と要支援をまたぐ時は/.test(await p.locator('.rev-to').innerText()));
      await p.click('#evAdd'); await vis(at(n, 'care_level')); await p.waitForTimeout(600);
      if (n === 1) t('担当: 介護度を決めるまで［確定］を押せない', await at(1, 'care_mgr').locator('[data-act="done"]').isDisabled() && /先に「入居者マスタ/.test(await at(1, 'care_mgr').innerText()));
      await at(n, 'care_level').locator('select').selectOption(lv); await at(n, 'care_level').locator('input').nth(0).fill('2027-12-31');
      await at(n, 'care_level').locator('[data-act="done"]').click(); await vis(dlg, 3000);
    };
    const yes = async () => { await p.waitForTimeout(450); await p.click('dialog[open] .sud-btn.pri'); await p.waitForTimeout(2200); };
    await add(1, RID, '要介護1');
    t('担当: またぐ時は、確かめの窓にどこからどこへ変わるかが出る', /要支援2から要介護1へ変わるので、担当の事業所が、ふつうは地域包括支援センターから居宅介護支援事業所に変わります/.test(await dlg.innerText()) && !/一緒に「見送り」/.test(await dlg.innerText())); await shot(p, '36-担当の確かめ');
    await yes(); const row = at(1, 'care_mgr');
    t('担当: またぐ時は見送りにせず、行に前後の介護度と今の担当が出る', marks(st) === 'care_level:done' && /要支援2 → 要介護1・入居者マスタの担当は「架空包括」/.test(await row.locator('.sue-now').innerText()) && /地域包括支援センターから居宅介護支援事業所へ引き継ぐ[^]*同じ事業所が続けて受け持つ時も/.test(await row.locator('.sue-want').innerText()), [marks(st), await row.innerText()]); await shot(p, '37-担当の引き継ぎ');
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
    t('担当: iPhone の幅で窓が横にはみ出さない', await p.evaluate(() => { const x = document.querySelector('#mEvent .box'); return x.scrollWidth <= x.clientWidth + 1; })); await p.setViewportSize({ width: 1280, height: 900 });
    const n0 = saves.length; await row.locator('[data-act="done"]').click(); await p.waitForTimeout(1500);
    t('担当: ［確定］は記録だけ（入居者マスタを書かない）', marks(st) === 'care_level:done,care_mgr:done' && saves.length === n0 && w.master.get(RID).careOffice === '架空包括' && await row.count() === 0, marks(st));
    /* 窓の間に、ほかの端末が前の介護度を要支援に直した */
    await add(2, '1002', '要介護3'); const said = /一緒に「見送り」/.test(await dlg.innerText()); w.master.recs.get('1002').careLevel = '要支援1'; await yes();
    t('担当: 窓の間にまたぐ形に変わったら、見送りにせず行を残す', said && marks(st) === 'care_level:done,care_mgr:done,care_level:done' && /⚠ 要支援1から要介護3へ変わる/.test(await msg()) && /要支援1 → 要介護3/.test(await at(2, 'care_mgr').locator('.sue-now').innerText()), marks(st));
    /* 見送りの記録だけ失敗 */
    w.mgrFail = true; await add(3, '1003', '要介護4'); await yes(); w.mgrFail = false;
    t('担当: 見送りの記録だけ失敗しても、介護度は入り、行が残って自分で見送れる', w.master.get('1003').careLevel === '要介護4' && /「確定」にしました/.test(await msg()) && /見送り」にできていません/.test(await msg()) && /種類は変わりません/.test(await at(3, 'care_mgr').innerText()), await msg());
    await at(3, 'care_mgr').locator('[data-act="skip"]').click(); await p.waitForTimeout(1500);
    t('担当: 残った行を見送れる', marks(st).endsWith('care_mgr:skip') && await at(3, 'care_mgr').count() === 0, marks(st));
    /* 介護度を見送った方は、入居者マスタから前後が分からないので決めつけない */
    await p.click('#evTab-add'); await p.selectOption('#evWho', '1004'); await p.check('#evKind-care_change'); await p.fill('#evDay', D); await p.locator('#evDay').blur(); await p.click('#evAdd'); await vis(at(4, 'care_level')); await p.waitForTimeout(500);
    await at(4, 'care_level').locator('[data-act="skip"]').click(); await p.waitForTimeout(1500);
    t('担当: 介護度を見送った方は、またぐかを決めつけず人に任せる', /分かりません/.test(await at(4, 'care_mgr').locator('.sue-now').innerText()) && !await at(4, 'care_mgr').locator('[data-act="done"]').isDisabled(), await at(4, 'care_mgr').innerText());
    t('担当: 共通 DB へ介護度・事業所の名前を送らない・画面のエラー 0', !/要介護|要支援|架空/.test(JSON.stringify(st.rpc)) && !st.errors.length, st.errors); await ctx.close();
  },
  /* 担当の決め直し: 取り消し・先に見送った・編集画面で入れた・ほかの端末で決めた */
  async mgr2() {
    const w = world(), D = jst(-20), set = (id, lv, o) => Object.assign(w.master.recs.get(id), { careLevel: lv, careCertStart: '2026-01-01', careCertEnd: '2026-12-31', careLevelHistory: [], careOffice: '架空包括' }, o || {});
    set(RID, '要介護2'); set('1002', '要支援2'); set('1003', '要介護1', { careCertStart: D, careCertEnd: '2027-12-31', careLevelHistory: [{ value: '要支援1', certStart: '2026-01-01', certEnd: '2026-12-31' }] }); set('1004', '');
    const { p, st, ctx } = await open(w, 'resident-master.html');
    await vis(p.locator('#evOpen')); await p.click('#evOpen'); await vis(p.locator('#evWho'));
    const dlg = p.locator('dialog[open]').filter({ hasText: 'この内容で保存しますか' }).first(), msg = () => p.locator('.rev-msg').first().textContent(), last = () => (marks(st).split(',').pop());
    const at = (n, x) => p.locator('.sue-row[data-ev="' + n + '"][data-target="' + x + '"]');
    const add = async (n, id) => { await p.click('#evTab-add'); await p.selectOption('#evWho', id); await p.check('#evKind-care_change'); await p.fill('#evDay', D); await p.locator('#evDay').blur(); await p.click('#evAdd'); await vis(at(n, 'care_level')); await p.waitForTimeout(600); };
    const fill = async (n, lv) => { await at(n, 'care_level').locator('select').selectOption(lv); await at(n, 'care_level').locator('input').nth(0).fill('2027-12-31'); await at(n, 'care_level').locator('[data-act="done"]').click(); await vis(dlg, 3000); };
    const yes = async () => { await p.waitForTimeout(450); await p.click('dialog[open] .sud-btn.pri'); await p.waitForTimeout(2000); };
    const press = async (n, x, a) => { await at(n, x).locator('[data-act="' + a + '"]').click(); await p.waitForTimeout(1500); };
    /* 入れ間違いを取り消して、またぐ介護度に決め直す */
    await add(1, RID); await fill(1, '要介護3'); await yes();
    t('担当の決め直し: またがない時は、見送りにしたと知らせる', last() === 'care_mgr:skip' && /「担当（居宅・地域包括）」は「見送り」にしました/.test(await msg()), await msg());
    await p.click('#evTab-board'); await p.locator('.rev-card[data-ev="1"] tr[data-target="care_level"] button').click(); await p.waitForTimeout(2500);
    t('担当の決め直し: 介護度の記録を取り消すと、担当の見送りも「まだ」に戻り、そう知らせる', marks(st).endsWith('care_level:undo,care_mgr:undo') && /見送りも取り消した/.test(await msg()), [marks(st), await msg()]);
    set(RID, '要介護2'); await p.click('#evReload'); await p.waitForTimeout(1200); await p.click('#evTab-here'); await p.waitForTimeout(500); await fill(1, '要支援2');
    t('担当の決め直し: 決め直した時に、またぐ知らせが出る', /要介護2から要支援2へ変わる[^]*居宅介護支援事業所から地域包括支援センターに変わります/.test(await dlg.innerText())); await yes();
    t('担当の決め直し: 担当の行が残る', await at(1, 'care_mgr').count() === 1 && /要介護2 → 要支援2/.test(await at(1, 'care_mgr').innerText()));
    /* 介護度を決める前に担当を見送っていた */
    await add(2, '1002'); await press(2, 'care_mgr', 'skip'); await fill(2, '要介護1');
    t('担当の決め直し: 先に見送っていても、またぐ時は窓に出る', /要支援2から要介護1へ変わる/.test(await dlg.innerText())); await yes();
    t('担当の決め直し: 先に見送っていた時は、決め直すよう知らせる', /もう「見送り」になっています/.test(await msg()) && await p.locator('.rev-msg.rev-ng').count() === 1, await msg()); await shot(p, '38-担当の決め直し');
    /* 前の期間より古い所に、開始の空いた行がある方（窓と行の文が食い違わない） */
    await p.click('#evTab-board'); await p.locator('.rev-card[data-ev="2"] tr[data-target="care_level"] button').click(); await p.waitForTimeout(2500);
    set('1002', '要支援2', { careLevelHistory: [{ value: '要介護1', certStart: '', certEnd: '' }] }); await p.click('#evTab-here'); await p.waitForTimeout(300); await p.click('#evReload'); await p.waitForTimeout(1200);
    t('担当の決め直し: 取り消した後は、前に入れた値が残らない', await at(2, 'care_level').locator('select').inputValue() === '' && !await at(2, 'care_level').locator('[data-act="done"]').isDisabled());
    await fill(2, '要介護1'); await yes();
    t('担当の決め直し: 古い所に開始の空いた行があっても、行に前後が出る', /要支援2 → 要介護1・/.test(await at(2, 'care_mgr').innerText()), await at(2, 'care_mgr').innerText());
    /* 編集画面で先に入れてあった方（窓は出ない） */
    await add(3, '1003'); await press(3, 'care_level', 'done');
    t('担当の決め直し: 編集画面で入れてあった方も、またぐ時は行に出る', last() === 'care_level:done' && /要支援1 → 要介護1/.test(await at(3, 'care_mgr').innerText()));
    /* 窓を開いている間に、ほかの端末が介護度を直した */
    w.master.recs.get('1003').careLevel = '要支援2'; const n = marks(st); await press(3, 'care_mgr', 'done');
    t('担当の決め直し: 出した物と変わっていたら記録せず、行を直して見せる', marks(st) === n && /出した物と変わって/.test(await msg()) && /要支援1 → 要支援2/.test(await at(3, 'care_mgr').innerText()), [marks(st), await msg(), await at(3, 'care_mgr').innerText()]);
    await press(3, 'care_mgr', 'done'); t('担当の決め直し: 見直した後は記録できる', marks(st) === n + ',care_mgr:done', marks(st));
    /* 介護度が空の方・ほかの端末で確定した時 */
    await add(4, '1004'); set('1004', '要介護1', { careCertStart: D, careCertEnd: '2027-12-31' }); w.marks[4] = { care_level: { s: 'done', who: '職員乙', at: '2026-12-23T00:10:00Z' } };
    await press(4, 'billing', 'done'); await p.waitForTimeout(800);
    t('担当の決め直し: ほかの端末で確定した方は読み直し、前の介護度が無い方は担当が決まっているかを出す', /前の介護度は入っていません（今度は要介護1）/.test(await at(4, 'care_mgr').innerText()) && /初めての認定の方・事業対象者/.test(await at(4, 'care_mgr').innerText()), await at(4, 'care_mgr').innerText());
    /* 入居者マスタの読み取りが一覧より遅い時: 前後を見せないまま記録しない */
    const m0 = marks(st); w.slow = 1500; await p.click('#evReload'); await p.waitForTimeout(700); await p.click('#evReload', { timeout: 3000 }).catch(() => 0); await vis(at(4, 'care_mgr')); await at(4, 'care_mgr').locator('[data-act="done"]').click(); await p.waitForTimeout(5000);
    t('担当の決め直し: 行に前後が出る前に押した［確定］は記録しない', marks(st) === m0 && /まだ出ていなかったか/.test(await msg()) && /要介護1/.test(await at(4, 'care_mgr').innerText()), [marks(st), await msg()]);
    w.slow = 0; await add(5, '1005').catch(() => 0); w.slow = 1500; set('1005', '要介護1', { careCertStart: D, careCertEnd: '2027-12-31', careLevelHistory: [{ value: '要支援1', certStart: '2026-01-01', certEnd: '2026-12-31' }] }); w.marks[5] = { care_level: { s: 'done', who: '職員乙', at: '2026-12-23T00:10:00Z' } };
    await press(5, 'billing', 'done'); await p.waitForTimeout(3000);
    t('担当の決め直し: 読み取りが遅くても、読めたら行に前後が出る', /要支援1 → 要介護1/.test(await at(5, 'care_mgr').innerText()), await at(5, 'care_mgr').innerText()); w.slow = 0;
    t('担当の決め直し: 共通 DB へ介護度を送らない・画面のエラー 0', !/要介護|要支援|架空/.test(JSON.stringify(st.rpc)) && !st.errors.length, st.errors); await ctx.close();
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
