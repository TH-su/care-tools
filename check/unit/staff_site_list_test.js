/* 職員マスタの事業所の区分を足す・名前を変える・消す（法人設定の sites）と、職員ごとの変更の記録の試験（2026-12-06 本人指示）
   実行: node check/unit/staff_site_list_test.js
   守ること:
     1. 法人設定に区分の一覧（sites）が無い時は今と1字も変わらない（区分は旧い4つ・名前は施設情報・足した区分なし）
     2. 一覧の形の確かめ（12まで・名前は8字まで・重なり・予約語・コードの形・使う区分＝一覧の消していない区分）
     3. 足した区分の所属は sitesJson。厨房の導出・事業所別の人数・兼務比率が足した区分でも同じ規則で動く
     4. 区分を外す時、在職中（休職中・厨房の兼務を含む）の方がいれば止める。退職した方だけなら止めない
     5. 画面: 外す区分に在職中の方がいれば保存の前に止め、人数と名前を出す。一覧を読めていない時は消させない
     6. 変更の記録: 開いた時だけ読み、別の方へ移った答えは捨て、読めない時は「確かめられません」（「記録はありません」と言わない）
     7. SUStf.history: スイッチが切・現場の端末・切り替える前は google、関数が無ければ old、値の鍵は受け取らない
   ★公開リポジトリの試験。氏名は記号的な架空の名前だけを使う。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const CALC_PATH = path.join(ROOT, 'staff-master-calc.js');
const JS = fs.readFileSync(path.join(ROOT, 'staff-master.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'staff-master.html'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
function fresh() { delete require.cache[require.resolve(CALC_PATH)]; return require(CALC_PATH); }
function grab(name) {
  const i = JS.indexOf('\nfunction ' + name + '(');
  const j = i >= 0 ? i : JS.indexOf('\nasync function ' + name + '(');
  if (j < 0) throw new Error('関数が見つかりません: ' + name);
  let d = 0, seen = false;
  for (let k = JS.indexOf('{', j); k < JS.length; k++) {
    if (JS[k] === '{') { d++; seen = true; } else if (JS[k] === '}') { d--; if (seen && d === 0) return JS.slice(j, k + 1); }
  }
  throw new Error('終わりが見つかりません: ' + name);
}
const J = JSON.stringify;
const XA = 'xa1b2c3', XB = 'xb9z8y7';
const SITES = [{ code: 'facility', label: '施設' }, { code: 'visit', label: '訪問' }, { code: 'day', label: '通所' }, { code: XA, label: '第二通所' }];
const CORP_X = { sites: SITES, activeSites: ['facility', 'visit', 'day', XA], kitchenSites: { facility: 50, day: 50 } };

console.log('\n— 1 一覧が無い時は今のまま —');
{
  const S = fresh();
  t('足した区分なし', J(S.SITE_X) === '[]');
  t('並びは旧い4つ', J(S.siteCodes()) === J(['facility', 'visit', 'day', 'cm']));
  t('旧い形の法人設定は sites を付けずに返す', J(S.normCorp({ activeSites: ['facility', 'day'], kitchenSites: { facility: 100 } })) === J({ activeSites: ['facility', 'day'], kitchenSites: { facility: 100 } }));
  t('旧い形では x の区分を使う事業所に入れられない', S.normCorp({ activeSites: ['facility', XA], kitchenSites: { facility: 100 } }) === null);
  t('事業所別の人数は今の5行（4つ＋指定なし）', S.siteStats([], '2026-04-01', '2027-03-31', '2026-12-06').length === 5);
  S.setSiteLabels({ facility: 'ホーム', visit: 'ヘルパー', day: 'デイ', cm: 'ケアプラン' });
  t('名前は施設情報の名前', S.SITE_LABEL.facility === 'ホーム' && S.ENUMS.primarySite.day === 'デイ');
}

console.log('\n— 2 一覧の形の確かめ —');
{
  const S = fresh();
  t('良い一覧は通る（並びは一覧の順）', J(S.normCorp(CORP_X)) === J({ activeSites: CORP_X.activeSites, kitchenSites: CORP_X.kitchenSites, sites: SITES }));
  t('使う区分が一覧と違えば外れ', S.normCorp(Object.assign({}, CORP_X, { activeSites: ['facility', 'visit', 'day'] })) === null);
  const many = []; for (let i = 0; i < 13; i++) many.push({ code: 'x' + String(i).padStart(6, '0'), label: '区分' + i });
  t('13は外れ（12まで）', S.normCorp({ sites: many, activeSites: many.map((x) => x.code), kitchenSites: { x000000: 100 } }) === null);
  const twelve = many.slice(0, 12);
  t('12は通る', !!S.normCorp({ sites: twelve, activeSites: twelve.map((x) => x.code), kitchenSites: { x000000: 100 } }));
  const bad = (lab) => S.normCorp({ sites: [{ code: 'facility', label: '施設' }, { code: XA, label: lab }], activeSites: ['facility', XA], kitchenSites: { facility: 100 } }) === null;
  t('9字は外れ', bad('あいうえおかきくけ'));
  t('8字は通る', !bad('あいうえおかきく'));
  t('空白は外れ', bad('第二 通所'));
  t('同じ名前は外れ', bad('施設'));
  t('予約語（備考・事業所・厨房）は外れ', bad('備考') && bad('事業所') && bad('厨房'));
  t('コードの形が違えば外れ', S.normCorp({ sites: [{ code: 'xABCDEF', label: 'あ' }], activeSites: ['xABCDEF'], kitchenSites: { xABCDEF: 100 } }) === null);
  t('知らない鍵は外れ', S.normCorp({ sites: [{ code: 'facility', label: '施設', color: 'red' }], activeSites: ['facility'], kitchenSites: { facility: 100 } }) === null);
  const withGone = { sites: [{ code: 'facility', label: '施設' }, { code: XB, label: '施設', gone: true }], activeSites: ['facility'], kitchenSites: { facility: 100 } };
  t('消した区分（墓標）は名前の重なりに数えない', !!S.normCorp(withGone));
  t('墓標を使う区分に入れると外れ', S.normCorp(Object.assign({}, withGone, { activeSites: ['facility', XB] })) === null);
  t('厨房の兼務先は使う区分から', S.normCorp(Object.assign({}, CORP_X, { kitchenSites: { facility: 50, cm: 50 } })) === null);
  t('名前の断りの文: 9字', /8字まで/.test(S.siteLabelError('あいうえおかきくけ', [])));
  t('名前の断りの文: 重なり', /同じ名前/.test(S.siteLabelError('施設', ['施設'])));
  t('名前の断りの文: 空', /入れてください/.test(S.siteLabelError('  ', [])));
  let n = 0; const rnd = () => [0.1, 0.2, 0.3, 0.4, 0.5, 0.6][n++ % 6];
  const c = S.newSiteCode(rnd, []);
  t('新しいコードは x と英数6字', /^x[a-z0-9]{6}$/.test(c));
  n = 0;
  t('今の一覧と重なるコードは作らない', S.newSiteCode(rnd, [c]) !== c);
}

console.log('\n— 3 足した区分の所属・名前・人数 —');
{
  const S = fresh();
  t('当てられる', S.setCorp(CORP_X) === true);
  t('足した区分が並ぶ', J(S.SITE_X) === J([XA]) && J(S.siteCodes()) === J(['facility', 'visit', 'day', XA]));
  t('名前は一覧の名前（主たる事業所の選択肢にも）', S.SITE_LABEL[XA] === '第二通所' && S.ENUMS.primarySite[XA] === '第二通所');
  S.setSiteLabels({ facility: 'ホーム', visit: 'ヘルパー', day: 'デイ', cm: 'ケアプラン' });
  t('一覧に書いた旧い区分の名前は施設情報より先（仮置き）', S.SITE_LABEL.facility === '施設' && S.LABELS.siteFacility === '施設');
  t('一覧に無い旧い区分（居宅）は施設情報の名前', S.SITE_LABEL.cm === 'ケアプラン');
  const a = { id: '1', name: '甲', hireDate: '2020-04-01', sitesJson: [XA], siteFacility: false, siteVisit: false, siteDay: false, siteCm: false };
  const b = { id: '2', name: '乙', hireDate: '2020-04-01', sitesJson: JSON.stringify([XA]), siteFacility: true };
  t('sitesJson（配列）で所属', S.belongsTo(a, XA) === true && S.belongsTo(a, 'facility') === false);
  t('sitesJson（文字）でも所属', S.belongsTo(b, XA) === true);
  t('壊れた sitesJson は所属なし', S.belongsTo({ sitesJson: '{x' }, XA) === false);
  const k = { id: '3', name: '丙', hireDate: '2020-04-01', primarySite: 'kitchen', sitesJson: [XA] };
  t('足した区分に印がある厨房の方は導出しない', S.belongsTo(k, 'facility') === false && J(S.siteRatios(k)) === '{}');
  const kd = { id: '4', name: '丁', hireDate: '2020-04-01', primarySite: 'kitchen', sitesJson: [] };
  t('印が無い厨房の方は今までどおり導出', S.belongsTo(kd, 'facility') === true && J(S.siteRatios(kd)) === J({ facility: 50, day: 50 }));
  t('兼務比率は足した区分のキーも残す', J(S.siteRatios({ sitesJson: [XA], siteFacility: true, siteRatiosJson: { facility: 30, [XA]: 70 } })) === J({ facility: 30, [XA]: 70 }));
  const st = S.siteStats([a, b], '2026-04-01', '2027-03-31', '2026-12-06');
  const row = st.find((x) => x.site === XA);
  t('事業所別の人数に足した区分の行がある', !!row && row.head === 2 && row.label === '第二通所');
  t('事業所の指定なしに足した区分の方を入れない', st[st.length - 1].head === 0);
  t('null で既定へ戻すと足した区分は消える', S.setCorp(null) === true && J(S.SITE_X) === '[]' && !(XA in S.ENUMS.primarySite) && S.SITE_LABEL.facility === 'ホーム');
}

console.log('\n— 4 区分を外す時の在職中の数え方 —');
{
  const S = fresh();
  S.setCorp(CORP_X);
  const rows = [
    { id: '1', name: '甲', hireDate: '2020-04-01', retireDate: '', sitesJson: [XA] },
    { id: '2', name: '乙', hireDate: '2020-04-01', retireDate: '2026-03-31', sitesJson: [XA] },
    { id: '3', name: '丙', hireDate: '2020-04-01', retireDate: '2027-03-31', onLeave: true, siteVisit: true },
    { id: '4', name: '丁', hireDate: '2020-04-01', primarySite: 'kitchen' }
  ];
  const r = S.sitesInUse(rows, [XA, 'visit', 'day', 'cm'], '2026-12-06');
  const by = {}; r.forEach((x) => { by[x.code] = x; });
  t('足した区分: 在職中の方だけ数える（退職した方は数えない）', by[XA] && by[XA].n === 1 && J(by[XA].names) === J(['甲']));
  t('休職中で退職日がまだ先の方は数える', by.visit && by.visit.n === 1);
  t('厨房の兼務で導出される方も数える', by.day && by.day.n === 1 && J(by.day.names) === J(['丁']));
  t('誰もいない区分は返さない', !by.cm);
  t('退職日が今日の方は数えない', S.sitesInUse([{ name: '戊', retireDate: '2026-12-06', sitesJson: [XA] }], [XA], '2026-12-06').length === 0);
  const many = []; for (let i = 0; i < 12; i++) many.push({ name: 'N' + i, sitesJson: [XA] });
  const m = S.sitesInUse(many, [XA], '2026-12-06')[0];
  t('名前は10名まで・人数は全部', m.n === 12 && m.names.length === 10);
}

console.log('\n— 5 画面: 区分の一覧の編集と保存の前の止め —');
{
  const S = fresh();
  S.setCorp(CORP_X);
  const sb = { SC: () => S, txt: (v) => (v === undefined || v === null ? '' : String(v)), ST: { loaded: true, rows: [] }, CORP: { list: null } };
  sb.corpLabel = (c) => S.SITE_LABEL[c] || c;
  sb.corpNow = () => S.corp();
  sb.siteLabelOf = (c) => S.SITE_LABEL[c] || c;
  vm.createContext(sb);
  vm.runInContext(['corpListError', 'corpRemovedCodes', 'corpInUseText', 'corpLiveList', 'corpListLabel'].map(grab).join('\n'), sb);
  const keep = { sites: SITES, activeSites: ['facility', 'visit', 'day', XA], kitchenSites: { facility: 50, day: 50 } };
  t('外さない保存は止めない', sb.corpListError(keep) === '');
  const drop = { sites: SITES.slice(0, 3).concat([{ code: XA, label: '第二通所', gone: true }]), activeSites: ['facility', 'visit', 'day'], kitchenSites: { facility: 50, day: 50 } };
  t('誰もいない区分は消せる', sb.corpListError(drop) === '');
  sb.ST.rows = [{ id: '9', name: '甲', hireDate: '2020-04-01', sitesJson: [XA] }];
  const e = sb.corpListError(drop);
  t('在職中の方がいれば止め、区分名・人数・名前を出す', /消せません/.test(e) && /第二通所: 1名（甲）/.test(e), e);
  sb.ST.loaded = false;
  t('一覧を読めていない時は消させない', /読み込んでください/.test(sb.corpListError(drop)));
  sb.ST.loaded = true; sb.ST.rows = [];
  t('名前の誤りを先に出す', /8字まで/.test(sb.corpListError({ sites: [{ code: 'facility', label: 'あいうえおかきくけ' }], activeSites: ['facility'], kitchenSites: { facility: 100 } })));
  t('一覧に無い旧い区分（居宅）と同じ名前は止める（反証レビュー 2026-12-06）', /同じ名前/.test(sb.corpListError({ sites: [{ code: 'facility', label: '施設' }, { code: XA, label: '居宅' }], activeSites: ['facility', XA], kitchenSites: { facility: 100 } })));
  t('一覧に入っている旧い区分の名前と同じなら、重なりの断り（同じ名前の欄）で止まる', !!sb.corpListError({ sites: [{ code: 'cm', label: '居宅' }, { code: XA, label: '居宅' }], activeSites: ['cm', XA], kitchenSites: { cm: 100 } }));
  t('区分を全部消すと止める', /1つ以上/.test(sb.corpListError({ sites: [{ code: XA, label: 'あ', gone: true }], activeSites: [], kitchenSites: {} })));
  const del = grab('onCorpSiteDelete');
  t('消す前に在職中の方を見て、いれば消さずに理由を出す', del.indexOf('sitesInUse') >= 0 && del.indexOf('sitesInUse') < del.indexOf('SUDialog.confirm'));
  t('消す時は確かめの窓を出す（保存までは確定しない）', /SUDialog\.confirm\('「' \+ lab \+ '」の区分を一覧から消します。\\n保存を押すまで確定しません/.test(del));
  t('保存した足した区分は墓標で残す', /x\.gone = true/.test(del));
  t('区分の一覧の編集は受け口が siteList を名乗る時だけ', /capsHas\('siteList'\)/.test(grab('corpListMode')));
  t('受け口が古い間は sites を送らない（今の使う事業所のチェック）', /if \(CORP\.listOn\) return readCorpList\(\);/.test(grab('readCorpForm')));
  t('足した区分の所属も受け口が siteList の時だけ送る', /if \(capsHas\('siteList'\)\)[\s\S]*o\.sitesJson = xs;/.test(grab('collectForm')));
  t('知らない足した区分の印は持ち回る（落とさない）', /if \(!known && xs\.indexOf\(c\) < 0\) xs\.push\(c\);/.test(grab('collectForm')));
  t('欄を作り直す時は入力中のチェックと比率を引き継ぐ', /keep\[s\.code\] = \{ on:/.test(grab('rebuildXSites')) && /cb\.checked = keep\[code\]\.on/.test(grab('rebuildXSites')));
  t('法人設定を当てたら足した区分の欄を作り直す', /rebuildXSites\(\)/.test(grab('applyCorpResp')));
  t('読んだ行の足した区分（形の違う値は落とす）を持つ', /r\.sitesJson = toArr\(raw \? raw\.sitesJson : null\)\.filter/.test(grab('normRow')));
  t('法人設定を読む前でも足した区分の比率を落とさない', /\^x\[a-z0-9\]\{6\}\$/.test(grab('toRatioObj')));
  t('HTML に区分の一覧と「区分を足す」がある', /id="corpList"/.test(HTML) && /id="corpSiteAdd"/.test(HTML));
}

console.log('\n— 6 画面: 変更の記録 —');
{
  const els = {};
  const mk = () => ({ hidden: true, open: false, children: [], className: '', appendChild(c) { this.children.push(c); return c; }, replaceChildren() { this.children = []; } });
  ['histBox', 'histList', 'histState'].forEach((id) => { els[id] = mk(); });
  let resolve;
  const states = [];
  const sb = {
    $: (id) => els[id] || null, txt: (v) => (v === undefined || v === null ? '' : String(v)),
    ST: { detail: { id: 'A1' } }, HIST: { gen: 0 }, HIST_OP: { bulkSave: '保存' },
    clearNode: (n) => { if (n) n.children = []; },
    setState: (id, kind, title, detail) => { states.push({ id, kind, title, detail }); },
    fmtUpdatedAt: (v) => v, fieldLabel: (k) => ({ name: '氏名', siteFacility: '施設' }[k] || k),
    h: (tag, opt, kids) => ({ tag, opt, kids, appendChild() {} }),
    document: { createTextNode: (x) => x },
    window: { SUStf: { history: () => new Promise((ok) => { resolve = ok; }) } }
  };
  vm.createContext(sb);
  vm.runInContext(['resetHist', 'onHistToggle', 'histWhyText', 'loadHist'].map(grab).join('\n'), sb);
  sb.resetHist();
  t('職員を開いた時は閉じて出す（新規では出さない）', els.histBox.hidden === false && els.histBox.open === false);
  sb.ST.detail = { id: '' }; sb.resetHist();
  t('新規の職員では出さない', els.histBox.hidden === true);
  sb.ST.detail = { id: 'A1' };
  (async () => {
    /* 開いていない時は読まない */
    let called = 0; const orig = sb.window.SUStf.history; sb.window.SUStf.history = (id) => { called++; return orig(id); };
    els.histBox.open = false; sb.onHistToggle();
    t('閉じている時は読まない', called === 0);
    els.histBox.open = true; sb.onHistToggle();
    t('開いた時に読む', called === 1);
    sb.ST.detail = { id: 'B2' };            /* 読んでいる間に別の方へ移った */
    resolve({ ok: true, items: [{ at: '2026-12-06T10:00:00+09:00', by: 'a@example.com', op: 'bulkSave', keys: ['name'] }], since: null });
    await new Promise((r) => setImmediate(r));
    t('別の方へ移った答えは捨てる', els.histList.children.length === 0);
    sb.ST.detail = { id: 'A1' };
    sb.onHistToggle();
    resolve({ ok: false, why: 'error' });
    await new Promise((r) => setImmediate(r));
    const last = states[states.length - 1];
    t('読めない時は「確かめられません」（記録なしと言わない）', last.title === '確かめられません' && !/ありません/.test(last.title));
    sb.onHistToggle();
    resolve({ ok: false, why: 'google' });
    await new Promise((r) => setImmediate(r));
    t('切り替える前は「この保存先ではまだ見られません」', states[states.length - 1].title === 'この保存先ではまだ見られません');
    sb.onHistToggle();
    resolve({ ok: true, items: [{ at: 'T1', by: 'a@example.com', op: 'bulkSave', keys: ['name', 'siteFacility'] }, { at: 'T0', by: '', op: 'importRows', keys: [] }], since: 'T0' });
    await new Promise((r) => setImmediate(r));
    t('1件ごとに いつ・誰が・どの項目 を出す', els.histList.children.length === 3 && els.histList.children[0].tag === 'li');
    sb.onHistToggle();
    resolve({ ok: true, items: [], since: null });
    await new Promise((r) => setImmediate(r));
    t('記録が0件の時だけ「記録はまだありません」', states[states.length - 1].title === '記録はまだありません');
    els.histBox.open = false; sb.onHistToggle();
    t('閉じたら世代を進める（遅れた答えを捨てる）', sb.HIST.gen > 0);

    console.log('\n— 7 SUStf.history —');
    await stfTests();
    console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
    if (fail) process.exit(1);
  })().catch((e) => { console.error(e); process.exit(1); });
}

async function stfTests() {
  const SRC = fs.readFileSync(path.join(ROOT, 'su-stf.js'), 'utf8');
  function env(o) {
    const store = { su_device_role: o.field ? 'field' : 'office' };
    const rpcs = [];
    const auth = {
      STATUS: { OK: 'ok' },
      check: () => Promise.resolve({ status: o.login === false ? 'no' : 'ok', role: o.role || 'office' }),
      client: () => ({ rpc: (name, args) => { rpcs.push([name, args]); if (name === 'stf_mode_get') return Promise.resolve({ data: { mode: o.mode || 'live' }, error: null }); return Promise.resolve(o.hist || { data: null, error: null }); } })
    };
    const w = { localStorage: { getItem: (k) => (k === 'su_backend_flags' ? JSON.stringify({ supabase: { staff: o.sw !== false } }) : (store[k] || null)), setItem() {} },
      SUKv: { _flags: () => ({ supabase: { staff: o.sw !== false } }) }, SUAuth: auth, setTimeout, clearTimeout, Promise, JSON, String, Array, Date };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(SRC.replace(/\}\)\(typeof window !== 'undefined' \? window : this\);\s*$/, '})(window);'), w);
    return { S: w.SUStf, rpcs };
  }
  let e = env({ sw: false });
  t('スイッチが切なら google（データベースを呼ばない）', (await e.S.history('A1')).why === 'google' && e.rpcs.length === 0);
  e = env({ field: true });
  t('現場の端末は google（呼ばない）', (await e.S.history('A1')).why === 'google' && e.rpcs.length === 0);
  e = env({ login: false });
  t('ログインしていなければ login', (await e.S.history('A1')).why === 'login');
  e = env({ role: 'field' });
  t('事務所・管理者でなければ denied', (await e.S.history('A1')).why === 'denied');
  e = env({ mode: 'shadow' });
  t('切り替える前は google', (await e.S.history('A1')).why === 'google' && !e.rpcs.some((x) => x[0] === 'stf_history'));
  e = env({ hist: { data: null, error: { code: 'PGRST202' } } });
  t('関数がまだ無ければ old', (await e.S.history('A1')).why === 'old');
  e = env({ hist: { data: { ok: true, items: [{ at: 'T', by: 'a@example.com', op: 'bulkSave', keys: ['name', 'bad key', 3], value: '秘' }], since: 'T' }, error: null } });
  const r = await e.S.history('A1');
  t('番号だけを送る', J(e.rpcs.find((x) => x[0] === 'stf_history')[1]) === J({ p_id: 'A1' }));
  t('項目の名前だけを受け取り、ほかの鍵（値）は持たない', r.ok === true && J(r.items[0]) === J({ at: 'T', by: 'a@example.com', op: 'bulkSave', keys: ['name'] }));
  e = env({ hist: { data: { ok: false, error: 'shadow' }, error: null } });
  t('データベースが shadow と答えたら google', (await e.S.history('A1')).why === 'google');
  t('番号が無ければ呼ばない', (await env({}).S.history('')).why === 'error');
}
