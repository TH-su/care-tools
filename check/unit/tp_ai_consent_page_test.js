/* tp_ai_consent_page_test.js — 個別機能訓練計画書（training-plan.html）の AI の下書きの2つの変更を、画面の実物の関数を切り出して確かめる（2026-12-07 本人指示）。
   1. 外部AIへ送ることの同意は、ログインしている人ごとに共通 DB（tp_ai_consent_get／put）へ日時つきで残す。端末には残さない。
      断った・ログインしていない・記録を読めない／書けない時は、AIへ1回も送らない（何も送らずに止める）
   2. AIの返事は欄へ直接書かず、前回との違い（案 aiProposal）にする。職員が全部「採る／採らない」を決めて確定した時に、採った欄だけを書く
   対象HTMLは環境変数 TP_HTML で差し替えられる。
   ★名前はすべて記号的な架空のもの。実在の利用者名を書かないこと。
     node check/unit/tp_ai_consent_page_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const HTML = process.env.TP_HTML || path.join(ROOT, 'training-plan.html');
const src = fs.readFileSync(HTML, 'utf8');
const DIFF_SRC = fs.readFileSync(path.join(ROOT, 'tp-ai-diff-calc.js'), 'utf8');
const MAIN_START = src.indexOf('<script>\n/* ═══════════════════════════════════════════════════════════════\n   TP_PURE_MODULE');
const APP = src.slice(src.indexOf('</script>\n<script>', MAIN_START) + 10);   /* 画面の本体（純関数の層の後ろ） */

/* function 名(…) { … } を波かっこの数で切り出す（画面の本体から探す） */
function cut(name, from) {
  const S = from || APP;
  const head = S.indexOf('function ' + name + '(');
  if (head < 0) throw new Error('not found: ' + name);
  let depth = 0, i = S.indexOf('{', head);
  for (; i < S.length; i++) {
    if (S[i] === '{') depth++;
    else if (S[i] === '}') { depth--; if (depth === 0) return S.slice(head, i + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
function varLine(name) {
  const m = new RegExp('^var ' + name + ' = [^\\n]*;', 'm').exec(APP);
  if (!m) throw new Error('var not found: ' + name);
  return m[0];
}
function varBlock(name) {   /* var X = [ … ].join('\n'); の塊 */
  const h = APP.indexOf('var ' + name + ' = [');
  const e = APP.indexOf("].join('\\n');", h);
  if (h < 0 || e < 0) throw new Error('block not found: ' + name);
  return APP.slice(h, e + 13);
}
function loadDiff(box) { vm.runInContext(DIFF_SRC, box); return box.TPDiff; }

let pass = 0, fail = 0;
function t(n, c, e) {
  if (c) { pass++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); }
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const s_ = (v) => (v == null ? '' : String(v));

/* ── 1. 同意（アカウントごと・共通 DB）── */
function consentEnv(opt) {
  opt = opt || {};
  const st = { rpc: [], ai: [], dialogs: 0, store: { tp_ai_notice_v1: '1', other: 'x' } };
  const db = { agreed: false, ver: '', at: '', n: 0 };
  const box = {
    st, db, uid: 'u-1',
    s_, Promise, JSON, Object, Number, String, Error, setTimeout, clearTimeout, RegExp,
    nowIso: () => '2026-12-07T03:00:00.000Z',
    withTimeout: (p) => p,
    tpHasLogin_: () => box.loggedIn !== false,
    tpAuthLoad_: () => Promise.resolve(),
    SU_READY: true, CFG: { url: 'https://script.google.com/macros/s/TEST/exec', token: 'tok' },
    AI_TIMEOUT_MS: 1000, TP_IS_ADMIN: false,
    tpTarget: () => ({}),
    localStorage: { getItem: (k) => (k in st.store ? st.store[k] : null), setItem: (k, v) => { st.store[k] = String(v); }, removeItem: (k) => { delete st.store[k]; } },
    SUDialog: { confirm: (m) => { st.dialogs++; st.lastDialog = m; return Promise.resolve(box.answer !== false); } },
    SU: { data: { training: { ai: (body) => { st.ai.push(body); return Promise.resolve(box.aiResp || { ok: true, status: 200, data: { content: [] } }); } } } },
    renderSample() {}, syncBatchAiVisibility() {}
  };
  box.window = box;
  box.SUAuth = {
    client: () => ({
      auth: { getSession: () => Promise.resolve({ data: { session: box.uid ? { user: { id: box.uid } } : null } }) },
      rpc: (fn, args) => {
        st.rpc.push({ fn, args: args ? clone(args) : null });
        const f = box.rpcFail && box.rpcFail[fn];
        if (f) return Promise.resolve(f === 'throw' ? Promise.reject(new Error('net')) : { data: null, error: f });
        if (fn === 'tp_ai_consent_get') return Promise.resolve({ data: { ok: true, agreed: db.agreed, ver: db.ver, at: db.at, n: db.n }, error: null });
        if (fn === 'tp_ai_consent_put') {
          db.n++; db.at = '2026-12-07T03:00:00Z'; db.agreed = args.p_action === 'grant'; db.ver = args.p_ver;
          return Promise.resolve({ data: { ok: true, at: db.at, n: db.n }, error: null });
        }
        return Promise.resolve({ data: null, error: { code: 'PGRST202' } });
      }
    })
  };
  vm.createContext(box);
  const code = [varLine('AI_NOTICE_VER'), varLine('AI_NOTICE_OLD_KEY'), cut('aiDropOldNotice'), 'aiDropOldNotice();',
    'var AI_CONSENT = null;', 'var AI_REVOKE_PENDING = null;', cut('aiRevokePending_'), varLine('AI_CONSENT_MS'), varBlock('AI_NOTICE_TEXT'),
    cut('aiConsentClient_'), cut('aiConsentRpcErr_'), cut('aiConsentRpc_'), cut('aiConsentState'), cut('aiConsentPut'),
    cut('aiConsentOk'), cut('aiNoticeOk'), cut('aiFetch'), cut('aiErrText'), cut('aiErrFatal'),
    cut('fmtJst_'), 'var AI_CONSENT_GEN = 0;', cut('renderAiConsent'), cut('aiConsentStart'), cut('aiConsentRevoke')].join('\n');
  vm.runInContext(code, box);
  return box;
}
async function errOf(p) { try { await p; return 'OK'; } catch (e) { return s_(e && e.message); } }

(async () => {
  console.log('\n【1】同意を断る・ログインしていない・記録できない時は、AIへ1回も送らない');
  {
    const b = consentEnv(); b.answer = false;
    t('説明で「キャンセル」なら AI_DECLINED', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_DECLINED');
    t('★AIへ送る関数は1回も呼ばれない', b.st.ai.length === 0, b.st.ai.length);
    t('説明は1回出た・同意は記録しない', b.st.dialogs === 1 && !b.st.rpc.some((r) => r.fn === 'tp_ai_consent_put'), b.st.rpc);
    t('説明の文は「あなたのアカウント」で聞く（「この端末で」ではない）', /あなたのアカウント/.test(b.st.lastDialog) && !/この端末で外部AI/.test(b.st.lastDialog));
  }
  {
    const b = consentEnv(); b.loggedIn = false;
    t('ログインしていなければ AI_CONSENT_LOGIN', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_CONSENT_LOGIN');
    t('★送らない・説明も出さない・共通 DB にも聞かない', b.st.ai.length === 0 && b.st.dialogs === 0 && b.st.rpc.length === 0);
    const b2 = consentEnv(); b2.uid = '';
    t('ログインの控えがあっても利用者が分からなければ AI_CONSENT_LOGIN', (await errOf(b2.aiFetch({ model: 'm' }))) === 'AI_CONSENT_LOGIN' && b2.st.ai.length === 0);
  }
  {
    const b = consentEnv(); b.rpcFail = { tp_ai_consent_put: { code: 'XX000', message: 'x' } };
    t('同意の記録（grant）が失敗したら AI_CONSENT_SAVE', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_CONSENT_SAVE');
    t('★送らない', b.st.ai.length === 0);
    const again = await errOf(b.aiFetch({ model: 'm' }));
    t('★控えも作らない（次もまた説明が出る）', again === 'AI_CONSENT_SAVE' && b.st.dialogs === 2 && b.st.ai.length === 0, [again, b.st.dialogs]);
    const b2 = consentEnv(); b2.rpcFail = { tp_ai_consent_put: 'throw' };
    t('記録の通信が届かなくても AI_CONSENT_SAVE・送らない', (await errOf(b2.aiFetch({ model: 'm' }))) === 'AI_CONSENT_SAVE' && b2.st.ai.length === 0);
    const b3 = consentEnv(); b3.rpcFail = { tp_ai_consent_get: { code: 'XX000' } };
    t('自分の記録を読めない時も AI_CONSENT_SAVE・説明も出さず送らない', (await errOf(b3.aiFetch({ model: 'm' }))) === 'AI_CONSENT_SAVE' && b3.st.ai.length === 0 && b3.st.dialogs === 0);
    const b5 = consentEnv(); b5.withTimeout = (p) => Promise.race([p, new Promise((_, ng) => setTimeout(() => ng(new Error('タイムアウト')), 20))]);
    vm.runInContext(cut('aiConsentClient_') + '\n' + cut('aiConsentRpc_'), b5);   /* 差し替えた時間切れを使わせる */
    const realClient = b5.SUAuth.client;
    b5.SUAuth.client = () => { const c = realClient(); c.rpc = () => new Promise(() => {}); return c; };
    t('★同意の記録の返事が来ない時は AI_CONSENT_SAVE・送らない', (await errOf(b5.aiFetch({ model: 'm' }))) === 'AI_CONSENT_SAVE' && b5.st.ai.length === 0 && b5.st.dialogs === 0);
    const b6 = consentEnv();
    const real6 = b6.SUAuth.client;
    b6.SUAuth.client = () => { const c = real6(); c.rpc = () => Promise.resolve({ data: { ok: false }, error: null }); return c; };
    t('★記録が ok でない答え（ok:false）も AI_CONSENT_SAVE・送らない', (await errOf(b6.aiFetch({ model: 'm' }))) === 'AI_CONSENT_SAVE' && b6.st.ai.length === 0);
    const b4 = consentEnv(); b4.rpcFail = { tp_ai_consent_get: { code: '42501' } };
    t('権限が無い（42501）は「このアカウントではAIを使えません」（AI_FORBIDDEN）・送らない', (await errOf(b4.aiFetch({ model: 'm' }))) === 'AI_FORBIDDEN' && b4.st.ai.length === 0);
  }

  console.log('\n【2】同意したら記録してから送る・控えはメモリだけ・同じ人なら聞き直さない');
  {
    const b = consentEnv();
    t('同意したら送れる', (await errOf(b.aiFetch({ model: 'm' }))) === 'OK');
    const put = b.st.rpc.filter((r) => r.fn === 'tp_ai_consent_put');
    t('★送る前に grant を今の説明の版で記録した', put.length === 1 && put[0].args.p_action === 'grant' && put[0].args.p_ver === b.AI_NOTICE_VER && b.AI_NOTICE_VER === 'tp-ai-notice-2', put);
    t('記録の後に AIへ1回だけ送った', b.st.ai.length === 1);
    const n0 = b.st.rpc.length;
    await b.aiFetch({ model: 'm' });
    t('★同じ人の2回目は共通 DB に聞き直さない（メモリの控え）・説明も出さない', b.st.rpc.length === n0 && b.st.dialogs === 1 && b.st.ai.length === 2, [b.st.rpc.length, n0]);
    t('★端末に同意の印を書かない（localStorage を使わない）', !Object.keys(b.st.store).some((k) => /notice|consent/.test(k)), b.st.store);
    b.uid = 'u-2'; b.db.agreed = false; b.answer = false;
    t('★アカウントが変わったら記録を読み直し、その人に聞く', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_DECLINED' && b.st.dialogs === 2 && b.st.ai.length === 2);
  }
  {
    const b = consentEnv(); b.db.agreed = true; b.db.ver = 'tp-ai-notice-1'; b.db.n = 3; b.answer = false;
    t('前の説明の版で同意していた人には、もう一度説明を出す（仮置き）', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_DECLINED' && b.st.dialogs === 1 && b.st.ai.length === 0);
    const b2 = consentEnv(); b2.db.agreed = true; b2.db.ver = 'tp-ai-notice-2';
    t('今の版で同意済みなら説明を出さずに送る', (await errOf(b2.aiFetch({ model: 'm' }))) === 'OK' && b2.st.dialogs === 0 && b2.st.ai.length === 1);
  }
  {
    const b = consentEnv(); b.db.agreed = true; b.db.ver = 'tp-ai-notice-2';
    await b.aiFetch({ model: 'm' });
    b.aiResp = { ok: false, error: 'ai_no_consent' };
    t('中継が同意なし（ai_no_consent）と断ったら AI_NO_CONSENT', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_NO_CONSENT');
    t('★メモリの控えを消す（次は記録を読み直す）', b.AI_CONSENT === null);
    b.aiResp = null; b.db.agreed = false; b.answer = false;
    const n0 = b.st.rpc.length;
    await errOf(b.aiFetch({ model: 'm' }));
    t('次の送信では記録を読み直して説明を出す', b.st.rpc.length > n0 && b.st.dialogs === 1);
  }
  {
    const b = consentEnv();
    ['AI_CONSENT_LOGIN', 'AI_CONSENT_SAVE', 'AI_NO_CONSENT'].forEach((c) => {
      const txt = b.aiErrText(new Error(c));
      t(c + ' の文は職員向け（記号・英語を出さない・送っていないことが分かる）', !/AI_|[A-Za-z]{4,}/.test(txt) && /送りません/.test(txt) && txt.indexOf('AIの呼び出しに失敗しました') < 0, txt);
      t('★' + c + ' は一括作成を止める（やり直しても同じ）', b.aiErrFatal(new Error(c)) === true);
    });
    t('★一括作成の止めた理由も同意の印を読み分ける', /BATCH_STOP_REASON = \(\/AI_DECLINED\|AI_NO_SUBJECT\|AI_READROLE\/\.test\(s_\(e && e\.message\)\) \|\| \/AI_CONSENT_LOGIN\|AI_CONSENT_SAVE\|AI_NO_CONSENT\/\.test/.test(APP));
  }

  console.log('\n【3】前の端末ごとの印（tp_ai_notice_v1）は起動時に消す・読まない');
  {
    const b = consentEnv();
    t('★起動時に古い印を消す（ほかの鍵は触らない）', !('tp_ai_notice_v1' in b.st.store) && b.st.store.other === 'x', b.st.store);
    t('★起動時の呼び出しが画面の本体にある', /function aiDropOldNotice\(\) \{[\s\S]*?removeItem\(AI_NOTICE_OLD_KEY\)[\s\S]*?\}\naiDropOldNotice\(\);/.test(APP));
    t('★古い印を読まない・書かない（アカウントの同意へ変換しない）', !/getItem\(AI_NOTICE|setItem\(AI_NOTICE|AI_NOTICE_KEY/.test(src) && (src.match(/'tp_ai_notice_v1'/g) || []).length === 1);
  }

  console.log('\n【4】設定の欄は共通 DB の記録を日本時間で出し、取り消しも記録する');
  {
    const els = {};
    const b = consentEnv();
    b.$ = (id) => (els[id] = els[id] || { textContent: '', hidden: false });
    b.db.agreed = true; b.db.ver = 'tp-ai-notice-2'; b.db.at = '2026-12-06T15:30:00Z'; b.db.n = 2;
    b.renderAiConsent();
    t('読み終わるまでボタンを隠す', els.btnAiConsent.hidden === true && els.btnAiConsentRevoke.hidden === true && /確かめています/.test(els.aiConsentState.textContent));
    await new Promise((r) => setTimeout(r, 5));
    t('★同意の日時を日本時間で出す（記録の数も）', /2026-12-07 00:30（日本時間）に外部AIへ送ることに同意/.test(els.aiConsentState.textContent) && /記録 2件/.test(els.aiConsentState.textContent), els.aiConsentState.textContent);
    t('同意済みなら「取り消す」だけを出す', els.btnAiConsent.hidden === true && els.btnAiConsentRevoke.hidden === false);
    await b.aiConsentRevoke();
    await new Promise((r) => setTimeout(r, 5));
    const put = b.st.rpc.filter((r) => r.fn === 'tp_ai_consent_put');
    t('★取り消しは revoke で記録する', put.length === 1 && put[0].args.p_action === 'revoke', put);
    t('取り消した後は「取り消し」と記録の数を出し、「説明を読んで送信を始める」を出す', /同意を取り消しています/.test(els.aiConsentState.textContent) && /記録 3件/.test(els.aiConsentState.textContent) && els.btnAiConsent.hidden === false, els.aiConsentState.textContent);
    t('取り消した後は送らない（もう一度説明が出る）', b.AI_CONSENT === null);
    b.answer = false;
    const n0 = b.st.rpc.length;
    await b.aiConsentRevoke();
    t('取り消しの確かめで「キャンセル」なら何も記録しない', b.st.rpc.filter((r) => r.fn === 'tp_ai_consent_put').length === 1 && b.st.rpc.length === n0);
    b.loggedIn = false;
    b.renderAiConsent();
    await new Promise((r) => setTimeout(r, 5));
    t('ログインしていなければ、確かめられないことと送らないことを出す', /ログインしていないため/.test(els.aiConsentState.textContent) && els.btnAiConsentRevoke.hidden === true);
    t('設定の欄の見出しと説明はアカウントごとの言い方', /外部AIへ送ることの同意（ログインしている人ごと）/.test(src) && />同意を取り消す</.test(src));
  }

  /* ── 2. AIの返事は案にする ── */
  console.log('\n【5】AI に返してもらう形・指示の規則10・版');
  {
    const box = { TPDiff: null };
    vm.createContext(box);
    loadDiff(box);
    vm.runInContext("var PLAN_KEYS = ['hopeSelf','hopeFamily','socialParticipation','homeEnvironment','shortGoalFunction','shortGoalActivity','shortGoalParticipation','longGoalFunction','longGoalActivity','longGoalParticipation','homeExercise','remarks'];" +
      "var EVAL_KEYS = ['shortAchievement','longAchievement','changes','issues'];\n" +
      [cut('evalSchema'), cut('planSchema'), cut('adjustSchema'), cut('reasonsSchema_'), cut('aiSchema')].join('\n'), box);
    ['next', 'backfill', 'fill_eval'].forEach((m) => {
      const sc = box.aiSchema(m);
      t('★' + m + ' は reasons を必ず返す（{field, why} の配列）', sc.required.indexOf('reasons') >= 0 && sc.properties.reasons && sc.properties.reasons.type === 'array' &&
        sc.properties.reasons.items.required.join() === 'field,why', sc.required);
    });
    const adj = box.aiSchema('adjust', ['shortGoalFunction']);
    t('1欄だけの言い換え（adjust）は今のまま（reasons なし）', !adj.properties.reasons && adj.required.join() === 'shortGoalFunction');
    t('★指示に規則10（reasons には変えた欄だけ・入力に無い事実を書かない・field の書き方）がある',
      /'10\. mode が next・backfill・fill_eval の時は reasons も返す。reasons には、前の期（fill_eval ではその期）の文から変えた欄だけを'/.test(APP) &&
      /入力に無い事実を書かない/.test(APP.slice(APP.indexOf("'10. mode"), APP.indexOf("'【入力の形】'"))) &&
      /"plan\.programs\.<0〜3>\.content"/.test(APP) && /"evalPrev\.<欄名>"/.test(APP));
    t('★規則9（伏せ字）はそのまま', /'9\. 〔ご本人〕〔ご本人・姓〕〔ご本人・名〕〔ご本人・かな〕〔利用者1〕〔人名1〕などは、氏名を伏せた記号。記号は〔 〕も数字もそのままの形で使い、実名を推測して書かない。',/.test(APP));
    /* ★送る項目は今のまま（aiInput は欄の名前で拾う）。案・確定の記録を持つ期を渡しても送る中身は1バイトも変わらない */
    const ib = { s_, JSON, Object, Number, String };
    vm.createContext(ib);
    vm.runInContext("var PLAN_KEYS = ['hopeSelf','hopeFamily','socialParticipation','homeEnvironment','shortGoalFunction','shortGoalActivity','shortGoalParticipation','longGoalFunction','longGoalActivity','longGoalParticipation','homeExercise','remarks'];" +
      "var EVAL_KEYS = ['shortAchievement','longAchievement','changes','issues'];" +
      "var FIELDS = { changes: { limit: 200 }, issues: { limit: 200 }, hopeSelf: { limit: 120 }, 'programs.0.content': { limit: 60 }, shortGoalFunction: { limit: 60 } };\n" +
      APP.slice(APP.indexOf('var NEXT_GOAL_KEYS = ['), APP.indexOf('];', APP.indexOf('var NEXT_GOAL_KEYS = [')) + 2) + '\n' +
      [cut('getPath'), cut('aiLimits'), cut('aiPrev'), cut('aiSampleWire'), cut('aiAdjustInput'), cut('aiInput')].join('\n'), ib);
    const pl0 = { hopeSelf: '散歩', shortGoalFunction: '（機能）甲', changes: '変化', issues: '課題', programs: [{ content: '体操' }] };
    const pl1 = Object.assign(clone(pl0), { aiProposal: { v: 1, mode: 'next', items: [{ part: 'plan', f: 'hopeSelf', before: '散歩', after: '案の文・架空 太郎さん', why: '理由', d: '' }] },
      aiReviewLog: [{ at: 'a', by: '職員甲', take: ['plan.hopeSelf'] }] });
    const sm = { achievement: { short: '一部', long: '' }, trend: '維持', tags: [], note: '', envChange: '', adlNote: '' };
    ['next', 'fill_eval', 'backfill'].forEach((m) => {
      const a = JSON.stringify(ib.aiInput(m, pl0, pl0, pl0, sm)), b = JSON.stringify(ib.aiInput(m, pl1, pl1, pl1, sm));
      t('★' + m + ': 案・記録を持つ期を渡しても送る中身は同じ（案の文を送らない）', a === b && b.indexOf('案の文') < 0 && b.indexOf('aiProposal') < 0, b.slice(0, 120));
    });
    const ad = JSON.stringify(ib.aiInput('adjust', pl1, null, null, sm, { fields: ['shortGoalFunction'], cur: pl1 }));
    t('★adjust: 案・記録の中身を送らない', ad.indexOf('案の文') < 0 && ad.indexOf('aiProposal') < 0 && ad.indexOf('aiReviewLog') < 0, ad);
    t("版は 'tp-rewrite-v7d'", /var AI_VER = 'tp-rewrite-v7d';/.test(APP));
    const gen = cut('aiGenerate');
    t('生成の上限は 6000・1欄の言い換えは 1024 のまま', /max_tokens: 6000,/.test(gen) && /max_tokens: 1024,/.test(gen) && !/max_tokens: 4096/.test(gen));
    t('tp-ai-diff-calc.js を training-plan-form.js の直後で読む（公開の許可もある）',
      src.indexOf('<script src="training-plan-form.js?v=2026-09-24"></script>\n<!--') > 0 && /<script src="tp-ai-diff-calc\.js\?v=2026-12-07"><\/script>/.test(src) &&
      src.indexOf('tp-ai-diff-calc.js?v=2026-12-07"></script>') > src.indexOf('training-plan-form.js?v=2026-09-24"></script>') &&
      fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n').indexOf('!/tp-ai-diff-calc.js') >= 0);
  }

  console.log('\n【6】期を読み直す時（normalizePlan）は案と記録を残し、無い計画には足さない・次の期へ写さない');
  {
    function loadTP(file, withDiff) {
      const raw = fs.readFileSync(file, 'utf8');
      const mark = raw.indexOf('TP_PURE_MODULE');
      const OPEN = raw.indexOf('(function (global) {', mark < 0 ? 0 : mark);
      const END = "})(typeof window !== 'undefined' ? window : this);";
      const CLOSE = raw.indexOf(END, OPEN);
      const sb = {};
      vm.createContext(sb);
      if (withDiff) loadDiff(sb);
      vm.runInContext(raw.slice(OPEN, CLOSE + END.length), sb);
      return sb.TP;
    }
    const NOW = loadTP(HTML, true), BARE = loadTP(HTML, false);
    const OLD = loadTP(path.join(ROOT, 'check', 'fixtures', 'training-plan-mask-main.mjs'), false);
    const sample = { planId: 'A1', planDate: '2026-10-01', status: 'reviewed', hopeSelf: '散歩したい', shortGoalFunction: '（機能）甲',
      programs: [{ content: '体操' }], origin: { kind: 'ai', source: 'next' }, statusLog: [{ status: 'reviewed', at: 'x', by: '職員甲' }] };
    t('★案の無い計画は直す前の版と1バイトも同じ形', JSON.stringify(NOW.normalizePlan(clone(sample))) === JSON.stringify(OLD.normalizePlan(clone(sample))));
    t('★案の無い計画に aiProposal・aiReviewLog の鍵を足さない', !('aiProposal' in NOW.normalizePlan(clone(sample))) && !('aiReviewLog' in NOW.normalizePlan(clone(sample))));
    const withProp = Object.assign(clone(sample), {
      aiProposal: { v: 1, mode: 'next', at: 'a', model: 'm', by: 'b', basePlanId: 'A0', items: [
        { part: 'plan', f: 'shortGoalFunction', before: '（機能）甲', after: '（機能）乙', why: 'w', d: 'take' },
        { part: 'plan', f: 'precautions', before: '', after: '知らない欄', d: '' }] },
      aiReviewLog: [{ at: 'a', by: 'b', mode: 'next', take: ['plan.hopeSelf', 'plan.nope'] }]
    });
    const n = NOW.normalizePlan(withProp);
    t('★案を残し、知らない欄の案は捨てる（tp-ai-diff-calc.js の normProposal）', n.aiProposal && n.aiProposal.items.length === 1 && n.aiProposal.items[0].d === 'take', n.aiProposal);
    t('★確定の記録を残す（知らない欄の名前は捨てる）', Array.isArray(n.aiReviewLog) && n.aiReviewLog.length === 1 && n.aiReviewLog[0].take.join() === 'plan.hopeSelf', n.aiReviewLog);
    const nb = BARE.normalizePlan(clone(withProp));
    t('部品が無い時は写しのまま残す（消さない）', nb.aiProposal && nb.aiProposal.items.length === 2 && nb.aiReviewLog.length === 1);
    const bad = NOW.normalizePlan(Object.assign(clone(sample), { aiProposal: { v: 9 } }));
    t('形の違う案は捨てる', !('aiProposal' in bad));
    const add = cut('addPlanAt');
    t('★次の期を作る時（addPlanAt）は前の期の案と記録を写さない',
      /var p = base \? TP\.normalizePlan\(JSON\.parse\(JSON\.stringify\(base\)\)\) : TP\.emptyPlan\(d\);[\s\S]*delete p\.aiProposal; delete p\.aiReviewLog;[\s\S]*DOC\.plans\.push\(p\);/.test(add));
  }

  console.log('\n【7】aiRun は欄へ直接書かず案を作る');
  function runEnv() {
    const st = { toasts: [], errs: [], gen: [], dirty: 0, edits: 0 };
    const base = { planId: 'P1', seq: 1, status: 'signed', planDate: '2026-07-01',
      hopeSelf: '散歩したい', shortGoalFunction: '（機能）甲を保つ', remarks: '', programs: [{ content: '体操' }, { content: '' }, { content: '' }, { content: '' }],
      shortAchievement: '', longAchievement: '', changes: '', issues: '', statusLog: [], origin: { kind: 'human' }, generation: {} };
    const p = Object.assign(clone(base), { planId: 'P2', seq: 2, status: 'none', planDate: '2026-10-01', origin: { kind: 'human', source: '' } });
    const box = {
      st, s_, Promise, JSON, Object, Number, String, Error, setTimeout, clearTimeout, RegExp,
      DOC: { plans: [base, p] }, curPlanIdx: 1, curMasterId: 'M1', aiBusy: false, aiRewording: false, AI_NOTES: {}, AI_UNDO: {},
      AI_REWORD_MSG: '', TPD: null,
      curPlan: () => box.DOC.plans[box.curPlanIdx],
      aiReady: () => true, sampleOf: () => ({ trend: '維持', achievement: {}, tags: [] }), aiModel: () => 'm1',
      clearAiError() {}, setAiBusy(on) { box.aiBusy = !!on; }, setAdjustBusy() {}, requestGeneration() {},
      showAiError: (m) => st.errs.push(m), toast: (m) => st.toasts.push(m), markDirty: () => { st.dirty++; }, renderEdit: () => { st.edits++; }, tpsGo: (n) => { st.steps = (st.steps || []).concat([n]); },
      $: () => ({ focus() {}, disabled: false, textContent: '' }),
      tpHold_: () => 1, tpSame_: () => true,
      nowIso: () => '2026-12-07T05:00:00.000Z', currentStaffName: () => '職員甲',
      aiShapeNotes: () => [], aiErrText: (e) => s_(e && e.message), pushNote: (l, m) => l.push(m),
      SUDialog: { confirm: () => { st.asked = (st.asked || 0) + 1; return Promise.resolve(box.answer !== false); } },
      aiGenerate: (req) => { st.gen.push(req); return Promise.resolve({ out: box.out, notes: [] }); },
      TP: { STATUS_LABEL: { printed: '印刷済', signed: '家族署名受領済' }, goalRepeats: () => ({ fields: [] }) },
      FIELDS: { shortGoalFunction: { label: '短期目標（機能）', limit: 60 }, remarks: { label: '備考', limit: 120 }, changes: { label: 'Ⅲ 実施による変化', limit: 200 } }
    };
    vm.createContext(box);
    loadDiff(box);
    vm.runInContext(['var EVAL_KEYS = [\'shortAchievement\',\'longAchievement\',\'changes\',\'issues\'];', varLine('AI_VER'),
      varLine('TPD_PART'), varLine('TPD_REWORD_WHY'), varLine('AI_SAME_KEYS'), cut('getPath'), cut('setPath'), cut('planIdxOf'),
      cut('aiRun'), cut('tpdReady_'), cut('tpdNorm_'), cut('tpdLabel_'), cut('tpdPlanById_'), cut('tpdBaseOf_'),
      cut('aiProposalReplaceOk'), cut('storeAiProposal'), cut('autoRewordProposal'),
      cut('aiProposalConfirm'), cut('snapshotFields'), cut('finalizeAiWrite'),
      'function setStatus(v) { var q = curPlan(); q.status = v; q.statusLog.push({ status: v, at: nowIso(), by: currentStaffName() }); return true; }',
      'function fillReportExplainedDate(t, notes) { st.filled = (st.filled || 0) + 1; return false; }',
      'function aiTextWarnings() { return []; }', 'function renderPlanSelect() { st.planSel = (st.planSel || 0) + 1; }'].join('\n'), box);
    return { box, p, base };
  }
  const OUT = { plan: { hopeSelf: '散歩したい', shortGoalFunction: '（機能）甲を高める', remarks: '備考の案', programs: [{ content: '体操' }] },
    evalPrev: { shortAchievement: '達成', longAchievement: '一部', changes: '起き上がりが安定した', issues: '' },
    reasons: [{ field: 'plan.shortGoalFunction', why: '達成のため' }, { field: 'evalPrev.changes', why: '様子より' }] };
  {
    const { box, p, base } = runEnv();
    box.out = clone(OUT);
    const p0 = JSON.stringify(p), b0 = JSON.stringify(base);
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    t('AIへ1回頼んだ', box.st.gen.length === 1 && box.st.gen[0].mode === 'next');
    const after = clone(p); delete after.aiProposal;
    t('★欄へ直接書かない（この期も前の期も、案の鍵のほかは1バイトも同じ）', JSON.stringify(after) === p0 && JSON.stringify(base) === b0);
    t('★案（aiProposal）を作る・違う所だけ・初めは決めていない', p.aiProposal && p.aiProposal.items.map((x) => x.part + '.' + x.f).join() ===
      'plan.shortGoalFunction,plan.remarks,base.shortAchievement,base.longAchievement,base.changes' && p.aiProposal.items.every((x) => x.d === ''), p.aiProposal && p.aiProposal.items);
    t('理由が欄に付く・前の期の番号を持つ', p.aiProposal.items[0].why === '達成のため' && p.aiProposal.items[4].why === '様子より' && p.aiProposal.basePlanId === 'P1');
    t('保存の流れに乗せる（markDirty）', box.st.dirty >= 1);

    console.log('\n【8】確定で採った欄だけを書く');
    const items = p.aiProposal.items;
    box.aiProposalConfirm('P2');
    t('★決めていない案があると確定しない（何も書かない）', p.aiProposal && p.shortGoalFunction === '（機能）甲を保つ' && /まだ選んでいない案/.test(box.st.toasts[box.st.toasts.length - 1]));
    box.TPDiff.decide(p.aiProposal, 0, 'take'); box.TPDiff.decide(p.aiProposal, 1, 'skip');
    box.TPDiff.decide(p.aiProposal, 2, 'skip'); box.TPDiff.decide(p.aiProposal, 3, 'skip'); box.TPDiff.decide(p.aiProposal, 4, 'take');
    const keepItems = clone(items);
    box.aiProposalConfirm('P2');
    t('★採った欄だけを書く（目標は書き、採らない備考は書かない）', p.shortGoalFunction === '（機能）甲を高める' && p.remarks === '');
    t('★前の期の報告書欄も採った欄だけ（変化は書き、採らない達成度は空のまま）', base.changes === '起き上がりが安定した' && base.shortAchievement === '' && base.longAchievement === '');
    t('この期は「AI生成」・来歴は AI（版 v7d）', p.status === 'draft_ai' && p.origin.kind === 'ai' && p.origin.promptVersion === 'tp-rewrite-v7d' && p.origin.basePlanId === 'P1', [p.status, p.origin]);
    t('★署名済の前の期は状態を下げない・AIが入れた欄の印（evalOrigin）を付ける', base.status === 'signed' && base.evalOrigin && base.evalOrigin.fields.join() === 'changes' && base.evalOrigin.confirmed === false, base.evalOrigin);
    t('★案を消し、確定の記録を1行足す（欄の名前だけ）', !('aiProposal' in p) && p.aiReviewLog.length === 1 && p.aiReviewLog[0].take.join() === 'plan.shortGoalFunction,base.changes' &&
      p.aiReviewLog[0].skip.length === 3 && JSON.stringify(p.aiReviewLog).indexOf('甲を高める') < 0, p.aiReviewLog);
    t('「元に戻す」の控えを取った（書く前の値）', box.AI_UNDO.P2 && box.AI_UNDO.P2.fields.shortGoalFunction === '（機能）甲を保つ' && box.AI_UNDO.P1 && box.AI_UNDO.P1.fields.changes === '');
    t('Ⅲを入れた前の期の説明日を補う処理を通した', box.st.filled === 1);
    t('案の写しは元のまま（確定で案の文を書き換えない）', JSON.stringify(keepItems[0].after) === JSON.stringify('（機能）甲を高める'));
  }
  {
    const { box, p, base } = runEnv();
    box.out = clone(OUT);
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    p.aiProposal.items.forEach((_, i) => box.TPDiff.decide(p.aiProposal, i, 'skip'));
    const p0 = clone(p); delete p0.aiProposal;
    const b0 = JSON.stringify(base);
    box.aiProposalConfirm('P2');
    const p1 = clone(p); delete p1.aiReviewLog;
    t('★全部「採らない」なら欄・状態・来歴を変えない（案を消し記録を足すだけ）', JSON.stringify(p1) === JSON.stringify(p0) && JSON.stringify(base) === b0 && p.aiReviewLog.length === 1);
  }
  {
    const { box, p } = runEnv();
    box.out = clone(OUT);
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    p.aiProposal.items.forEach((_, i) => box.TPDiff.decide(p.aiProposal, i, 'take'));
    p.shortGoalFunction = '職員が直した';
    p.status = 'printed';
    const before = JSON.stringify(p);
    box.aiProposalConfirm('P2');
    t('★印刷済の期は確定しない（何も書かない・知らせる）', JSON.stringify(p) === before && box.st.errs.length === 1 && /印刷済/.test(box.st.errs[0]));
    p.status = 'reviewed';
    box.aiProposalConfirm('P2');
    t('★案を作った後に直された欄は書かない（今の値のまま・知らせる）', p.shortGoalFunction === '職員が直した' && p.remarks === '備考の案' && /直されていた/.test(box.AI_NOTES.P2.join()), box.AI_NOTES.P2);
  }
  {
    const { box, p } = runEnv();
    box.out = clone(OUT);
    p.status = 'signed';
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    t('★署名済の期は AIへ頼まない（止めて知らせる）', box.st.gen.length === 0 && box.st.errs.length === 1 && !p.aiProposal);
  }
  {
    const { box, p } = runEnv();
    box.out = clone(OUT);
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    box.answer = false;
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    t('未確定の案がある時は置き換えてよいかを聞き、「キャンセル」なら頼まない', box.st.asked === 1 && box.st.gen.length === 1);
    box.answer = true;
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    t('「OK」なら新しい案に置き換える', box.st.asked === 2 && box.st.gen.length === 2 && p.aiProposal.items.every((x) => x.d === ''));
  }
  {
    /* 目標の言い直し（2回目の呼び出し）は、まだ決めていない案だけを書き換え、決めた案は変えない */
    const { box, p } = runEnv();
    box.out = clone(OUT);
    let calls = 0;
    box.TP.goalRepeats = () => (calls++ === 0 ? { fields: ['shortGoalFunction', 'shortGoalActivity'] } : { fields: [] });
    box.aiGenerate = (req) => {
      box.st.gen.push(req);
      if (req.mode === 'adjust') return Promise.resolve({ out: { shortGoalFunction: '（機能）言い直した', shortGoalActivity: '（活動）言い直した' }, notes: [] });
      return Promise.resolve({ out: box.out, notes: [] });
    };
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 10));
    const adj = box.st.gen[1];
    t('言い直しは案を当てた仮の形を送る（欄には書かない）', adj && adj.mode === 'adjust' && adj.plan.shortGoalFunction === '（機能）甲を高める' && p.shortGoalFunction === '（機能）甲を保つ', adj && adj.plan.shortGoalFunction);
    const g = p.aiProposal.items.find((x) => x.f === 'shortGoalFunction'), a = p.aiProposal.items.find((x) => x.f === 'shortGoalActivity');
    t('★まだ決めていない案を書き換え、無かった欄は新しい案として足す（どちらも未決定）', g.after === '（機能）言い直した' && g.d === '' && a && a.after === '（活動）言い直した' && a.d === '' && /言い回しを変えました/.test(a.why), p.aiProposal.items);
  }
  {
    const { box, p } = runEnv();
    box.out = clone(OUT);
    let calls = 0;
    box.TP.goalRepeats = () => (calls++ === 0 ? { fields: ['shortGoalFunction'] } : { fields: [] });
    let release;
    box.aiGenerate = (req) => {
      box.st.gen.push(req);
      if (req.mode === 'adjust') return new Promise((r) => { release = () => r({ out: { shortGoalFunction: '（機能）言い直した' }, notes: [] }); });
      return Promise.resolve({ out: box.out, notes: [] });
    };
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    box.TPDiff.decide(p.aiProposal, 0, 'skip');   /* 返事を待つ間に「採らない」を選んだ */
    release();
    await new Promise((r) => setTimeout(r, 5));
    t('★先に「採らない」と決めた案は言い直しで変えない', p.aiProposal.items[0].after === '（機能）甲を高める' && p.aiProposal.items[0].d === 'skip', p.aiProposal.items[0]);
  }

  console.log('\n【9】一括作成・窓・印刷');
  {
    const one = cut('runBatchAiForOpenResident');
    t('★一括作成も欄へ直接書かず案にする（描き直さない）・状態は AI生成', !/applyAi\(/.test(one) && /storeAiProposal\(tgt, baseTgt, r\.out, mode, BATCH_AI_MODEL, true\)/.test(one) &&
      /tgt\.status = 'draft_ai';\s*tgt\.statusLog\.push\(\{ status: 'draft_ai'/.test(one));
    t('一括の要約は「案として作りました」と書く', /前の期の報告書欄（達成度・Ⅲ）も案として作りました（画面で採る／採らないを選んでください）/.test(APP) && !/前の期の報告書欄（達成度・Ⅲ）も埋めました/.test(APP));
    const all = cut('runBatchAiAllResidents');
    t('★全員分は始める前に1回だけ同意を確かめ、だめなら開かず送らない', /aiConsentOk\(\)\.then\(function \(yes\) \{\s*if \(!yes\) \{[^}]*\}\s*if \(!batchStartBlocked\(\) && !dirty\) go\(\);/.test(all));
    const h = APP.indexOf("$('btnBatchAi').addEventListener('click'");
    const hs = APP.slice(h, APP.indexOf("$('btnBatchStop')", h));
    t('★1人分も始める前に同意を確かめてから期を作る', hs.indexOf('aiConsentOk()') > 0 && hs.indexOf('aiConsentOk()') < hs.indexOf('runBatchAiForOpenResident(') && /if \(!ok\) \{[^}]*\}[\s\S]*startBatchOne_\(lim\)/.test(hs));
    t('aiRun はもう欄へ直接書かない（applyAi を呼ばない）', !/applyAi\(/.test(cut('aiRun')));
    t('★案は印刷・PDFに出さない', /@media print\{#aiProposal,\.tpd-tag\{display:none !important\}\}/.test(src) && /<div id="aiProposal" aria-live="polite"><\/div>/.test(src));
    t('案の窓の見た目は tpd- の名前だけ・画面の中だけ', /@media screen\{\n  \.tpd-box\{/.test(src) && !/(^|\})\s*\.tpd-[a-z]+\{/m.test(src.slice(0, src.indexOf('@media screen{\n  .tpd-box{'))));
    const rp = cut('renderAiProposal');
    t('案の窓は値を textContent で入れる（innerHTML を使わない）・「理由の記載なし」・押した状態（aria-pressed）', !/innerHTML/.test(rp) && /理由の記載なし/.test(rp) && /aria-pressed/.test(rp) && /確定する/.test(rp) && /残りを全部採らない/.test(rp) && /前回と違う所はありませんでした/.test(rp));
    t('★「確定する」は全部決めた時だけ押せる', /ok\.disabled = !!und \|\| aiBusy;/.test(rp));
  }

  console.log('\n【10】2つの端末で重なった時の案と確定の記録（handleConflict）');
  {
    const mergeSrc = cut('tpdMergePlan_');
    const hc = cut('handleConflict');
    t('★重なりの突き合わせで、期ごとに案と記録を合わせる（tpdMergePlan_ を呼ぶ）', /var pm = tpdMergePlan_\(mp, sp, bp\), pmsg = pm === 1 \? TPD_BOTH_MSG : \(pm === 2 \? TPD_GONE_MSG : ''\);/.test(hc));
    t('★両方が変えた時の知らせは、その期の確かめること（AI_NOTES・保存の知らせで消えない）に残す',
      /pushNote\(AI_NOTES\[pnid\], '第' \+ \(mp\.seq \|\| '\?'\) \+ '期：' \+ pmsg\);/.test(hc));
    t('★知らせは選び直しの無い道（toast）と選び直しの窓の両方でも出す',
      /if \(propMsgs\.length\) toast\(propMsgs\.join\(''\)\);/.test(hc) && /box\.appendChild\(el\('p', 'muted', propMsgs\[pj\]\)\);/.test(cut('openConflictModal')));
    t('相手で案が無くなっていた時は「残しました」と言わない（別の文）', /他の端末で確定か取り消しがされていたため/.test(varLine('TPD_GONE_MSG')) && !/残しました/.test(varLine('TPD_GONE_MSG')));
    const box = { s_, JSON, Object, Number, String, Array };
    vm.createContext(box);
    loadDiff(box);
    vm.runInContext(cut('tpdReady_') + '\n' + mergeSrc, box);
    const PROP = { v: 1, mode: 'next', at: '2026-12-07T01:00:00Z', model: 'm', by: '職員甲', basePlanId: 'P1',
      items: [{ part: 'plan', f: 'remarks', before: '', after: '備考の案', why: '', d: '' }] };
    const LOG1 = { at: '2026-12-07T02:00:00Z', by: '職員甲', mode: 'next', model: 'm', take: ['plan.remarks'], skip: [], stale: [] };
    {
      /* A が確定（案を消し記録を足す）してサーバーに保存 → 古い B（案あり・記録なし）が保存して重なった */
      const base = { planId: 'P2', aiProposal: clone(PROP) };
      const mine = { planId: 'P2', aiProposal: clone(PROP) };
      const theirs = { planId: 'P2', aiReviewLog: [clone(LOG1)] };
      const both = box.tpdMergePlan_(mine, theirs, base);
      t('★A が確定した後に古い B が保存しても、案は生き返らない', !('aiProposal' in mine) && both === 0, mine);
      t('★確定の記録は消えない', mine.aiReviewLog.length === 1 && mine.aiReviewLog[0].take.join() === 'plan.remarks', mine.aiReviewLog);
    }
    {
      /* A で案を作ってサーバーに保存 → 古い B（案なし）が別の欄を直して保存して重なった */
      const base = { planId: 'P2' };
      const mine = { planId: 'P2', remarks: 'B が直した' };
      const theirs = { planId: 'P2', aiProposal: clone(PROP) };
      box.tpdMergePlan_(mine, theirs, base);
      t('★A で作った案は、B の保存で消えない', mine.aiProposal && mine.aiProposal.items.length === 1 && mine.aiProposal.at === PROP.at, mine);
    }
    {
      /* この端末で案を作った（相手は触っていない）→ この端末の案のまま */
      const base = { planId: 'P2' };
      const mine = { planId: 'P2', aiProposal: clone(PROP) };
      const theirs = { planId: 'P2' };
      box.tpdMergePlan_(mine, theirs, base);
      t('相手が案を触っていなければ、この端末の案のまま', mine.aiProposal && mine.aiProposal.at === PROP.at);
    }
    {
      /* 両方が違う案を作った → 相手を採り、知らせる */
      const base = { planId: 'P2' };
      const mine = { planId: 'P2', aiProposal: clone(PROP) };
      const other = clone(PROP); other.at = '2026-12-07T03:00:00Z';
      const theirs = { planId: 'P2', aiProposal: other };
      const both = box.tpdMergePlan_(mine, theirs, base);
      t('★両方が案を変えていたら相手の案を採り、知らせの印（1）を返す', both === 1 && mine.aiProposal.at === other.at);
    }
    {
      /* この端末で選びを変えた（採る）が、相手では確定して案が無くなっていた → 案は無し・知らせの印（2） */
      const base = { planId: 'P2', aiProposal: clone(PROP) };
      const dec = clone(PROP); dec.items[0].d = 'take';
      const mine = { planId: 'P2', aiProposal: dec };
      const theirs = { planId: 'P2', aiReviewLog: [clone(LOG1)] };
      const both = box.tpdMergePlan_(mine, theirs, base);
      t('★相手で確定済み・この端末で選びを変えていた時は案を戻さず、別の知らせ（2）', both === 2 && !('aiProposal' in mine) && mine.aiReviewLog.length === 1);
    }
    {
      /* 両方が確定の記録を足した → 和集合（同じ行は1つ） */
      const LOG2 = Object.assign(clone(LOG1), { at: '2026-12-07T04:00:00Z', by: '職員乙' });
      const mine = { planId: 'P2', aiReviewLog: [clone(LOG1), clone(LOG2)] };
      const theirs = { planId: 'P2', aiReviewLog: [clone(LOG1)] };
      box.tpdMergePlan_(mine, theirs, { planId: 'P2' });
      t('★確定の記録は和集合（同じ行は1つ・時刻の順）', mine.aiReviewLog.length === 2 && mine.aiReviewLog[0].at === LOG1.at && mine.aiReviewLog[1].by === '職員乙', mine.aiReviewLog);
      const none = { planId: 'P2' };
      box.tpdMergePlan_(none, { planId: 'P2' }, { planId: 'P2' });
      t('どちらにも案・記録が無ければ鍵を足さない', !('aiProposal' in none) && !('aiReviewLog' in none), none);
    }
  }

  console.log('\n【11】同意の取り消しを記録できなかった時');
  {
    const b = consentEnv(); b.db.agreed = true; b.db.ver = 'tp-ai-notice-2';
    const els = {};
    b.$ = (id) => (els[id] = els[id] || { textContent: '', hidden: false });
    await b.aiFetch({ model: 'm' });
    t('同意済みの人は説明なしで送れる（前提）', b.st.ai.length === 1 && b.st.dialogs === 0);
    b.rpcFail = { tp_ai_consent_put: { code: 'XX000' } };
    b.answer = true;
    await b.aiConsentRevoke();
    t('取り消しの記録に失敗したら、取り消し待ちの印を立てる', !!b.AI_REVOKE_PENDING && b.AI_CONSENT === null);
    t('画面の文は実際の動き（開いている間は毎回説明・読み込み直すと記録の上の同意に戻る・送り直して記録）を言う（仮置き）',
      /この画面を開いている間は、AIで作る時に毎回説明を出します/.test(els.aiState.textContent) && /読み込み直すと、記録の上の同意（取り消しが記録されていない）に戻ります/.test(els.aiState.textContent) &&
      /「同意を取り消す」をもう一度押して、記録してください/.test(els.aiState.textContent), els.aiState.textContent);
    await new Promise((r) => setTimeout(r, 5));
    t('設定の欄も「取り消しを記録できていません」と出し、取り消しを送り直すボタンを出す', /取り消しを記録できていません/.test(els.aiConsentState.textContent) && /読み込み直すと、記録の上の同意/.test(els.aiConsentState.textContent) && els.btnAiConsentRevoke.hidden === false && els.btnAiConsent.hidden === true, els.aiConsentState.textContent);
    b.rpcFail = null;
    const d0 = b.st.dialogs, ai0 = b.st.ai.length;
    b.answer = false;
    t('★印がある間は、記録が同意のままでも説明を出す（キャンセルなら送らない）', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_DECLINED' && b.st.dialogs === d0 + 1 && b.st.ai.length === ai0, [b.st.dialogs, d0]);
    b.answer = true;
    t('同意し直して記録できたら送る', (await errOf(b.aiFetch({ model: 'm' }))) === 'OK' && b.st.ai.length === ai0 + 1);
    t('★同意し直したら印を消す（次は説明なし）', b.AI_REVOKE_PENDING === null);
    const d1 = b.st.dialogs;
    await b.aiFetch({ model: 'm' });
    t('印を消した後は説明を出さない', b.st.dialogs === d1);
  }
  {
    const b = consentEnv(); b.db.agreed = true; b.db.ver = 'tp-ai-notice-2';
    b.$ = () => ({ textContent: '', hidden: false });
    b.rpcFail = { tp_ai_consent_put: 'throw' };
    b.answer = true;
    await b.aiConsentRevoke();
    t('通信が届かない取り消しも印を立てる', !!b.AI_REVOKE_PENDING);
    b.rpcFail = null;
    await b.aiConsentRevoke();
    t('★取り消しを送り直して記録できたら印を消す', b.AI_REVOKE_PENDING === null && b.db.agreed === false);
  }
  {
    const b = consentEnv(); b.loggedIn = false; b.answer = true;
    b.$ = () => ({ textContent: '', hidden: false });
    await b.aiConsentRevoke();
    t('ログインしていなくて取り消せない時も印を立てる（誰でも）', !!b.AI_REVOKE_PENDING && b.AI_REVOKE_PENDING.uid === '');
  }

  console.log('\n【12】未確定の案がある期の印刷・状態の確かめ・札');
  {
    const ok = cut('tpdPendingOf_') + '\n' + cut('tpdPendingOk_') + '\n' + cut('planIdxOf');
    const st = { asked: 0 };
    const p = { planId: 'P2', seq: 2, aiProposal: { v: 1 } }, q = { planId: 'P3', seq: 3 };
    const box = { st, s_, Promise, Object, curPlan: () => box.cur, cur: p, tpHold_: () => 1, tpSame_: () => true, DOC: { plans: [p, q] },
      SUDialog: { confirm: (m) => { st.asked++; st.msg = m; return Promise.resolve(box.answer); } } };
    vm.createContext(box);
    vm.runInContext(ok, box);
    box.cur = q;
    t('案の無い期は聞かずに進める', (await box.tpdPendingOk_(q)) === true && st.asked === 0);
    box.cur = p; box.answer = false;
    t('★案のある期は聞く・キャンセルなら進めない', (await box.tpdPendingOk_(p)) === false && st.asked === 1 && /まだ確定していないAIの案があります。このまま進めますか/.test(st.msg));
    box.answer = true;
    t('OK なら進める', (await box.tpdPendingOk_(p)) === true);
    {
      /* 次の期の案に、この期の報告書欄を書き先とする案（part 'base'）がある時も対象 */
      const a = { planId: 'A1', seq: 1 }, b = { planId: 'A2', seq: 2, aiProposal: { v: 1, basePlanId: 'A1', items: [{ part: 'base', f: 'changes', d: '' }] } };
      const c = { planId: 'A3', seq: 3 };
      box.DOC = { plans: [a, b, c] };
      box.cur = a; box.answer = false; st.asked = 0;
      t('★次の期の案にこの期の報告書欄の案があれば、この期も「未確定の案あり」', box.tpdPendingOf_(a) === true && box.tpdPendingOf_(c) === false);
      t('★その期を進める前にも聞く（次の期の案だと分かる文）', (await box.tpdPendingOk_(a)) === false && st.asked === 1 && /次の期の案の中に、この期の報告書欄の案があります/.test(st.msg), st.msg);
      b.aiProposal.items = [{ part: 'plan', f: 'remarks', d: '' }];
      t('次の期の案が計画書欄だけなら、この期は対象にしない', box.tpdPendingOf_(a) === false);
      b.aiProposal = { v: 1, basePlanId: 'ZZ', items: [{ part: 'base', f: 'changes', d: '' }] };
      t('書き先が別の期の案なら対象にしない', box.tpdPendingOf_(a) === false);
      box.DOC = { plans: [p, q] };
      box.cur = p;
    }
    box.SUDialog.confirm = () => { box.cur = q; return Promise.resolve(true); };
    t('窓の間に別の期へ移ったら進めない', (await box.tpdPendingOk_(p)) === false);
    t('★印刷（計画書・報告書・PDF＝ブラウザの印刷）の前に確かめる', /if \(p0 && tpdPendingOf_\(p0\)\) \{ tpdPendingOk_\(p0\)\.then\(function \(ok\) \{ if \(ok\) doPrintGo_\(host\); \}\); return; \}/.test(cut('doPrint')));
    t('★状態を印刷済・署名済へ選ぶ前に確かめ、やめたら選び直しを戻す', /\(v === 'printed' \|\| v === 'signed'\) && tpdPendingOf_\(p\)\) \{\s*tpdPendingOk_\(p\)\.then\(function \(ok\) \{\s*if \(ok\) setStatus\(v\);\s*else if \(curPlan\(\) === p\) \$\('fStatus'\)\.value = p\.status;/.test(cut('onStatusChange')));
    t('★「印刷済にする」「署名を受け取った」のボタンも確かめる', /if \(tpdPendingOf_\(p\)\) \{ tpdPendingOk_\(p\)\.then\(function \(ok\) \{ if \(ok\) markPrinted\(p\); \}\); return; \}/.test(APP) &&
      /if \(tpdPendingOf_\(p\)\) \{ tpdPendingOk_\(p\)\.then\(function \(ok\) \{ if \(ok\) markSigned\(p\); \}\); return; \}/.test(APP));
    t('setStatus の中では聞かない（同期のまま）', !/SUDialog|tpdPendingOk_/.test(cut('setStatus')));
    t('期の選び・期の一覧に「AIの案（未確定）」の札（文字で出す・画面だけ）', /if \(tpdPendingOf_\(p\)\) label \+= '・AIの案（未確定）';/.test(cut('renderPlanSelect')) &&
      /if \(pl && tpdPendingOf_\(pl\)\) row\.appendChild\(el\('span', 'tpd-tag', 'AIの案（未確定）'\)\);/.test(cut('renderTimeline')) && /\.tpd-tag\{/.test(src));
  }

  console.log('\n【12b】期の一覧は新しい期を上に並べる（本人指示 2026-12-22）');
  {
    t('期の一覧は終わり（新しい期）から描く', /for \(i = tl\.length - 1; i >= 0; i--\) \{\s*var it = tl\[i\];/.test(cut('renderTimeline')) && !/for \(i = 0; i < tl\.length; i\+\+\)/.test(cut('renderTimeline')));
  }

  console.log('\n【13】元に戻す・前の期・一括の「前回」・古い道を外した');
  {
    const { box, p, base } = runEnv();
    vm.runInContext(cut('aiUndo'), box);
    box.out = clone(OUT);
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    p.aiProposal.items.forEach((_, i) => box.TPDiff.decide(p.aiProposal, i, 'take'));
    box.aiProposalConfirm('P2');
    t('確定で欄に入った（前提）', p.shortGoalFunction === '（機能）甲を高める' && p.aiReviewLog.length === 1);
    box.aiUndo('P2');
    t('元に戻すと欄は書く前の値', p.shortGoalFunction === '（機能）甲を保つ');
    t('★確定の記録は消さず「戻した」の1行を足す', p.aiReviewLog.length === 2 && p.aiReviewLog[0].take.length > 0 && p.aiReviewLog[1].act === 'undo' && p.aiReviewLog[1].by === '職員甲', p.aiReviewLog);
    const n = box.TPDiff.normLog(p.aiReviewLog);
    t('戻した印は保存の形（normLog）でも残る', n[1].act === 'undo');
  }
  {
    const { box, p } = runEnv();
    vm.runInContext(cut('aiUndo'), box);
    box.AI_UNDO.P2 = { fields: { remarks: '' }, status: p.status, log: null, origin: {}, generation: {} };
    p.remarks = '調整した';
    box.aiUndo('P2');
    t('「AIで調整」の控えを戻した時は記録を足さない', !('aiReviewLog' in p) && p.remarks === '');
  }
  {
    const { box, p, base } = runEnv();
    p.aiProposal = { v: 1, mode: 'next', basePlanId: 'P1', items: [] };
    t('すぐ前の期なら案の前の期として使う', box.tpdBaseOf_(p) === base);
    const mid = { planId: 'PX', seq: 2 };
    box.DOC.plans.splice(1, 0, mid);
    t('★すぐ前の期でなくなったら前の期の案は入れない（null）', box.tpdBaseOf_(p) === null);
    p.aiProposal.items.push({ part: 'base', f: 'changes', before: '', after: '変化の案', why: '', d: 'take' });
    box.curPlanIdx = 2;
    box.aiProposalConfirm('P2');
    t('★確定しても、すぐ前でない期の報告書欄には書かない（入れられなかった案に数える）', base.changes === '' && p.aiReviewLog && p.aiReviewLog[0].stale.join() === 'base.changes', p.aiReviewLog);
    t('知らせは「すぐ前の期でなくなった」と言う（「直されていた」と言わない）', /前の期がすぐ前の期でなくなったため/.test(box.AI_NOTES.P2.join()) && !/直されていた/.test(box.AI_NOTES.P2.join()), box.AI_NOTES.P2);
  }
  {
    const one = cut('runBatchAiForOpenResident');
    t('★一括で2期以上作る時、AIへの「前回」「前々回」は案を当てた仮の形（TPDiff.virtual）を渡す', /prev: prevSend, prevprev: ppSend/.test(one));
    {
      /* 一括の中の仮の形を作る行を、そのまま動かす（1期目＝人の期・2期目＝一括で作った案のまま・3期目を作る時） */
      const a0 = one.indexOf('var prevSend ='), a1 = one.indexOf('return aiGenerateRetry(');
      const snippet = one.slice(a0, a1);
      const sb = { s_, JSON, Object, Array, tpdReady_: () => true };
      vm.createContext(sb);
      const DD = loadDiff(sb);
      const p1 = { planId: 'Q1', remarks: '', hopeSelf: '散歩', changes: '', issues: '', shortAchievement: '', longAchievement: '', programs: [{ content: '' }, { content: '' }, { content: '' }, { content: '' }] };
      const p2 = JSON.parse(JSON.stringify(Object.assign({}, p1, { planId: 'Q2' })));
      p2.aiProposal = DD.buildProposal({ mode: 'backfill', plan: p2, base: p1, at: 't2', basePlanId: 'Q1',
        out: { plan: { remarks: '2期目の備考の案' }, evalSelf: { changes: '2期目の変化の案', issues: '2期目の課題の案' },
          evalPrev: { changes: '1期目の変化の案', issues: '1期目の課題の案', shortAchievement: '達成', longAchievement: '一部' } } });
      vm.runInContext('var base = ' + JSON.stringify(p2) + '; var pp = ' + JSON.stringify(p1) + ';\n' + snippet, sb);
      t('★3期目を作る時、前々期（prevprev）の報告書欄（変化・課題）は前の期の案の分が入る（空でない）', sb.ppSend.changes === '1期目の変化の案' && sb.ppSend.issues === '1期目の課題の案', [sb.ppSend.changes, sb.ppSend.issues]);
      t('★前の期（prev）には自分の案の計画書欄と報告書欄（backfill の self）を当てる', sb.prevSend.remarks === '2期目の備考の案' && sb.prevSend.changes === '2期目の変化の案' && sb.prevSend.issues === '2期目の課題の案');
      t('仮の形には案・記録を写さず、元の期は変えない', !('aiProposal' in sb.prevSend) && !('aiProposal' in sb.ppSend) && sb.base.changes === '' && sb.pp.changes === '');
      vm.runInContext('var base = ' + JSON.stringify(Object.assign({}, p2, { aiProposal: Object.assign({}, p2.aiProposal, { basePlanId: 'ZZ' }) })) + '; var pp = ' + JSON.stringify(p1) + ';\n' + snippet, sb);
      t('前の期の案の書き先が前々期でなければ、前々期の報告書欄は当てない', sb.ppSend.changes === '');
      vm.runInContext('var base = ' + JSON.stringify(p1) + '; var pp = null;\n' + snippet, sb);
      t('案の無い期はそのまま渡す（同じ物）', sb.prevSend === sb.base && sb.ppSend === null);
    }
    t('差分は今までどおりこの期の今の値と比べる（storeAiProposal に渡すのは本物の期）', /storeAiProposal\(tgt, baseTgt, r\.out, mode, BATCH_AI_MODEL, true\)/.test(one));
    t('一括の注記に古い道（applyAi）を書かない', !/applyAi/.test(one));
    const box = { s_, JSON, Object, Array };
    vm.createContext(box);
    const D = loadDiff(box);
    const prev = { planId: 'P1', remarks: '写しのまま', hopeSelf: '散歩', aiProposal: { v: 1, mode: 'next', items: [{ part: 'plan', f: 'remarks', before: '写しのまま', after: '案の備考', d: '' }, { part: 'base', f: 'changes', before: '', after: 'x', d: '' }] }, aiReviewLog: [] };
    const v = D.virtual(prev, prev.aiProposal);
    t('仮の形は計画書欄の案だけを当て、案・記録は写さない（送る形を変えない）', v.remarks === '案の備考' && v.hopeSelf === '散歩' && !('aiProposal' in v) && !('aiReviewLog' in v) && !('changes' in v) && prev.remarks === '写しのまま');
    const bt = cut('runBatchAiAllResidents');
    const h = APP.indexOf("$('btnBatchAi').addEventListener('click'");
    t('★部品（TPDiff）が無ければ一括作成を始めない（何も送らない）', /if \(!tpdReady_\(\)\) \{ toast\('AIの案を見比べる部品を読み込めませんでした/.test(bt) &&
      /if \(!tpdReady_\(\)\) \{ toast\('AIの案を見比べる部品を読み込めませんでした/.test(APP.slice(h, APP.indexOf("$('btnBatchStop')", h))));
  }
  {
    ['applyAi', 'applyPlanToPlan', 'applyEvalToPlan', 'applyEvalPrevToBase', 'autoRewordGoals', 'aiWriteKeys', 'aiOverwriteOk'].forEach((name) => {
      t('★古い直接書く道 ' + name + ' は画面に無い', !new RegExp('function ' + name + '\\(').test(src) && !new RegExp('(?<![\\w.])' + name + '\\(').test(src));
    });
    t('「AIで調整」が使う putField は残す', /function putField\(/.test(src) && /putField\(p, notes, fields\[i\], o\[fields\[i\]\]\);/.test(cut('applyAiAdjust')));
    const rp = cut('renderAiProposal');
    t('★案の窓の見出しは「今の値」（前回の値と書かない）', /'今の値'/.test(rp) && !/前回の値/.test(rp));
    t('案が今も入れられるかは部品（TPDiff.isFresh）で判定する', /TPDiff\.isFresh\(it, p, base\)/.test(rp));
    const ar = cut('autoRewordProposal');
    t('言い直しの組み立ては部品（TPDiff.virtual・rewordItem）', /TPDiff\.virtual\(p, prop\)/.test(ar) && /TPDiff\.rewordItem\(pr, f, out\[f\], getPath\(tgt, f\), TPD_REWORD_WHY\)/.test(ar) && !/function virtualOf/.test(ar));
    t('理由の形は部品だけが持つ（届かない予備を置かない）', /function reasonsSchema_\(\) \{ return TPDiff\.reasonsSchema\(\); \}/.test(src));
  }

  console.log('\n【14】再レビューの直し（使い終わった案・部品が無い時・取り消し待ち・戻した記録・窓の描き直し）');
  {
    const box = { s_, JSON, Object, Number, String, Array };
    vm.createContext(box);
    loadDiff(box);
    vm.runInContext(cut('tpdReady_') + '\n' + cut('tpdMergePlan_'), box);
    const PROP = { v: 1, mode: 'next', at: '2026-12-07T01:00:00Z', model: 'm', by: '職員甲', basePlanId: 'P1',
      items: [{ part: 'plan', f: 'remarks', before: '', after: '備考の案', why: '', d: '' }] };
    const LOG = { at: '2026-12-07T02:00:00Z', by: '職員甲', mode: 'next', model: 'm', take: ['plan.remarks'], skip: [], stale: [] };
    {
      /* この端末で確定（案なし・記録あり）→ 相手は古い案の「採る」を押しただけ（at は基準と同じ）で保存していた */
      const base = { planId: 'P2', aiProposal: clone(PROP) };
      const mine = { planId: 'P2', aiReviewLog: [clone(LOG)] };
      const tp = clone(PROP); tp.items[0].d = 'take';
      const theirs = { planId: 'P2', aiProposal: tp };
      const r = box.tpdMergePlan_(mine, theirs, base);
      t('★この端末で確定した案は、相手が選びを変えただけなら生き返らない', !('aiProposal' in mine) && r === 0 && mine.aiReviewLog.length === 1, mine);
    }
    {
      /* この端末で確定 → 相手は案を作り直していた（at が違う・確定より後）→ 相手の新しい案は残す */
      const base = { planId: 'P2', aiProposal: clone(PROP) };
      const mine = { planId: 'P2', aiReviewLog: [clone(LOG)] };
      const np = clone(PROP); np.at = '2026-12-07T03:00:00Z';
      const r = box.tpdMergePlan_(mine, { planId: 'P2', aiProposal: np }, base);
      t('相手が作り直した新しい案は残し、知らせる', mine.aiProposal && mine.aiProposal.at === np.at && r === 1, mine);
    }
    {
      /* 基準に無い期（読み込んだ後に作った期）で、この端末が確定 → 相手には古い案が残っていた */
      const mine = { planId: 'P9', aiReviewLog: [clone(LOG)] };
      const theirs = { planId: 'P9', aiProposal: clone(PROP) };
      box.tpdMergePlan_(mine, theirs, null);
      t('★基準に無い期でも、確定の記録（案の at 以降の確定）があれば案は生き返らない', !('aiProposal' in mine) && mine.aiReviewLog.length === 1, mine);
    }
    {
      const nb = { s_, JSON, Object, Number, String, Array };
      vm.createContext(nb);
      vm.runInContext(cut('tpdReady_') + '\n' + cut('tpdMergePlan_'), nb);
      const mine = { planId: 'P2', aiProposal: clone(PROP), aiReviewLog: [] };
      const theirs = { planId: 'P2', aiReviewLog: [clone(LOG)] };
      t('部品が無い時は何も知らせない', nb.tpdMergePlan_(mine, theirs, null) === 0);
      t('★部品が無い時はサーバー側の案と記録をそのまま採る', !('aiProposal' in mine) && mine.aiReviewLog.length === 1 && mine.aiReviewLog[0].at === LOG.at, mine);
      const m2 = { planId: 'P2', aiReviewLog: [clone(LOG)] };
      nb.tpdMergePlan_(m2, { planId: 'P2', aiProposal: clone(PROP) }, null);
      t('サーバーに案があり記録が無ければ、案を採り記録の鍵は外す', m2.aiProposal && m2.aiProposal.at === PROP.at && !('aiReviewLog' in m2), m2);
    }
    t('★選び直しの窓を開く前と、やめた・Esc の後に案の窓を描き直す',
      /try \{ renderAiNotes\(curPlan\(\)\); \} catch \(e\) \{[^}]*\}[^\n]*\n  var modal = \$\('conflictModal'\);\n  modal\.classList\.add\('on'\);/.test(cut('openConflictModal')) &&
      /\$\('conflictModal'\)\.classList\.remove\('on'\);\n    renderAiNotes\(curPlan\(\)\);/.test(APP) &&
      /var cfWasOn = \$\('conflictModal'\)\.classList\.contains\('on'\);\n    \$\('conflictModal'\)\.classList\.remove\('on'\);\n    if \(cfWasOn\) renderAiNotes\(curPlan\(\)\);/.test(APP));
  }
  {
    /* 取り消しは記録を送る前に印を立てる・記録できた時だけ下ろす */
    const b = consentEnv(); b.db.agreed = true; b.db.ver = 'tp-ai-notice-2';
    b.$ = () => ({ textContent: '', hidden: false });
    await b.aiFetch({ model: 'm' });
    const real = b.SUAuth.client;
    let release;
    b.SUAuth.client = () => { const c = real(); const r0 = c.rpc; c.rpc = (fn, args) => (fn === 'tp_ai_consent_put' ? new Promise((ok) => { release = () => ok(r0(fn, args)); }) : r0(fn, args)); return c; };
    const pr = b.aiConsentPut('revoke');
    await new Promise((r) => setTimeout(r, 5));
    t('★取り消しの記録を待っている間から、取り消し待ちの印が立っている', !!b.AI_REVOKE_PENDING && b.AI_REVOKE_PENDING.uid === 'u-1');
    const st = await b.aiConsentState();
    t('★取り消し待ちの間は、届いた答え（記録の上はまだ同意）で同意の控えへ戻さない', st.agreed === true && b.AI_CONSENT === null);
    b.answer = false;
    const d0 = b.st.dialogs;
    t('取り消し待ちの間に送ろうとしたら説明を出す', (await errOf(b.aiFetch({ model: 'm' }))) === 'AI_DECLINED' && b.st.dialogs === d0 + 1);
    release();
    await pr;
    t('★記録できたら印を下ろす', b.AI_REVOKE_PENDING === null && b.db.agreed === false);
  }
  {
    /* 「戻した」の行は確定した期に1回だけ（前の期の控えを戻しても、前の期には足さない） */
    const { box, p, base } = runEnv();
    vm.runInContext(cut('aiUndo'), box);
    box.out = clone(OUT);
    box.aiRun('next', {});
    await new Promise((r) => setTimeout(r, 5));
    p.aiProposal.items.forEach((_, i) => box.TPDiff.decide(p.aiProposal, i, 'take'));
    box.aiProposalConfirm('P2');
    box.curPlanIdx = 0;
    box.aiUndo('P1');
    t('★前の期の控えを戻した時は、前の期ではなく確定した期に「戻した」を足す', !('aiReviewLog' in base) && p.aiReviewLog.length === 2 && p.aiReviewLog[1].act === 'undo', [base.aiReviewLog, p.aiReviewLog]);
    t('前の期の欄は戻った', base.changes === '');
    box.curPlanIdx = 1;
    box.aiUndo('P2');
    t('★同じ確定で2つ目の控えを戻しても「戻した」は1回だけ', p.aiReviewLog.length === 2 && p.shortGoalFunction === '（機能）甲を保つ', p.aiReviewLog);
  }

  console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  console.log('対象: ' + HTML);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 試験が最後まで動かなかった  → ' + (e && e.stack)); process.exit(1); });
