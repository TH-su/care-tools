/* 入居者マスタ：記録の完成度の画面の動き（2026-12-17 本人指示）
   実行: node check/unit/rm_rec_complete_test.js
   守ること:
     1. 一覧の札（rcardHtml）の番号の札の後ろに「記録 n%」を出す。在籍の方で判定できた項目がある時だけ・現場の端末では出さない
     2. 「📝 未入力」の上に項目ごとの欠けの数の表と欠けのある方の一覧を出す（氏名は esc を通す）・控え（getBulk）が無ければ出さない
     3. 札・表は画面だけ（@media print で隠す）
     4. メニューの札の控え rm_rc_due は、管理者と確かめた時だけ・人数と日付だけを書く（事務所のアカウント・現場の端末・判定できない時は書かない）
     5. 1打鍵ごとに数え直さない（控え・名簿・同意・項目が同じなら前の答え）
     6. 編集画面に「重要事項の説明の日」（disclosureDate・日付）の欄・名簿の読み取りの写し（su-res-read.js）も disclosureDate を返す
     7. 施設情報の recordComplete を読む（SUFacility.section の塊の名前）
     8. メニュー: 札の部品を読み、管理者だけに出し、口は呼ばず控えを読む
   ★氏名・番号は全て架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { masterJs, masterCss } = require('../master-page.cjs');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const JS = masterJs();
const HTML = read('resident-master.html');
const CSS = masterCss();
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
const tick = (n) => new Promise((r) => { let i = 0; (function f() { if (++i >= (n || 6)) r(); else setImmediate(f); })(); });
function cutF(src, name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つかりません: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}
function cutVar(src, name) { const m = new RegExp('^var ' + name + '=.*$', 'm').exec(src); if (!m) throw new Error('var ' + name); return m[0]; }

/* 架空の在籍3名（1人目は全部埋まる・2人目は定期薬と説明の日が欠け・3人目は自立） */
const BK = [
  { id: 901, name: '見本 甲', careLevel: '要介護2', careCertStart: '2026-04-01', careCertEnd: '2027-03-31', hospital: '見本医院', doctor: '', medsRegular: '見本薬A', family: [{ name: '見本 家族', contactOrder: '1' }], disclosureDate: '2026-04-01' },
  { id: 902, name: '<b>見本 乙</b>', careLevel: '要介護1', careCertStart: '2026-04-01', careCertEnd: '2027-03-31', hospital: '見本医院', doctor: '', medsRegular: '', family: [{ name: '見本 家族', contactOrder: '1' }], disclosureDate: '' },
  { id: 903, name: '見本 丙', careLevel: '自立', careCertStart: '', careCertEnd: '', hospital: '', doctor: '見本 医師', medsRegular: '見本薬B', family: [{ name: '見本 家族', contactOrder: '1' }], disclosureDate: '2026-05-01' }
];
function env(o) {
  o = o || {};
  const store = {};
  const ctx = {
    console, Promise, JSON, Object, Array, String, Math, Date, setTimeout, store,
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    getDeviceRole: () => (o.field ? 'field' : 'office'),
    devGen: 0, curView: 'std', bkRows: o.noBk ? null : BK,
    roster: BK.map((r) => ({ id: r.id, name: r.name, room: '20' + String(r.id).slice(-1), careLevel: r.careLevel, active: true })).concat([{ id: 904, name: '見本 丁', active: false }]),
    byKana: (a, b) => (a.id - b.id),
    todayISO: () => '2026-12-17',
    mcHasLogin_: () => o.login !== false,
    msAuthLoad_: () => Promise.resolve(),
    rmNote_: () => {},
    renders: 0
  };
  ctx.renderRoster = () => { ctx.renders++; };
  ctx.localStorage = { getItem: (k) => store[k] == null ? null : store[k], setItem: (k, v) => { store[k] = String(v); } };
  ctx.window = ctx;
  ctx.SUFacility = { ready: () => true, section: (n) => (n === 'recordComplete' ? (o.sec || null) : null) };
  ctx.SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: o.role || 'admin' }) };
  ctx.SUResPhoto = { consentGet: (ids) => { ctx.csCalls = (ctx.csCalls || 0) + 1; ctx.csIds = ids; return Promise.resolve(o.csFail ? { kind: 'denied', map: {} } : { kind: 'ok', map: { 901: { agreed: true }, 902: { agreed: false }, 903: { agreed: true } } }); } };
  vm.createContext(ctx);
  vm.runInContext(read('rec-complete-calc.js'), ctx);
  vm.runInContext([cutF(JS, 'shBase'), cutF(JS, 'bkOf')].join('\n'), ctx);
  const start = JS.indexOf('/* ── 記録の完成度（2026-12-17');
  const end = JS.indexOf('/* ── 体重の減り（2026-10-17 第3弾）──');
  if (start < 0 || end < start) throw new Error('記録の完成度の区間が見つかりません');
  vm.runInContext(JS.slice(start, end), ctx);
  return ctx;
}

(async () => {
  console.log('1. 一覧の札');
  t('rcardHtml の番号の札の後ろで rcTagHtml_ を呼ぶ', /tag no">No\.'\+esc\(r\.id\)\+'<\/span>':''\)\+\s*\n\s*\/\*[^\n]*\*\/\s*\n\s*\(typeof rcTagHtml_==='function'\?rcTagHtml_\(r\):''\)\+/.test(JS));
  let e = env();
  t('同意を読む前は顔写真の同意を数えず 5/5（甲）', /記録 100%/.test(e.rcTagHtml_({ id: 901, active: true })), e.rcTagHtml_({ id: 901, active: true }));
  e.rcAfterBk_(); await tick();
  t('同意を読んだ後: 甲 100%（緑）・乙 66%（赤の枠・欠けは title）', /class="tag rc"[^>]*>記録 100%/.test(e.rcTagHtml_({ id: 901, active: true })) &&
    /class="tag rc rc-low" title="欠け：服薬の一覧・重要事項の説明の日"[^>]*>記録 66%/.test(e.rcTagHtml_({ id: 902, active: true })), e.rcTagHtml_({ id: 902, active: true }));
  t('同意は在籍の方の番号だけで読む', JSON.stringify(e.csIds) === '[901,902,903]', e.csIds);
  t('退去の方・名簿に無い方には出さない', e.rcTagHtml_({ id: 904, active: false }) === '' && e.rcTagHtml_({ id: 999, active: true }) === '');
  t('控え（getBulk）が無ければ出さない', env({ noBk: true }).rcTagHtml_({ id: 901, active: true }) === '');
  const ef = env({ field: true });
  t('現場の端末では出さない・同意も読まない', ef.rcTagHtml_({ id: 901, active: true }) === '' && (ef.rcAfterBk_(), !ef.csCalls));

  console.log('2. 未入力の上の表');
  const blk = e.rcBlockHtml_();
  t('項目ごとの欠けの数（服薬の一覧 1・当たらない 自立の1名）', /<th scope="row">服薬の一覧<\/th><td class="rcn rc-bad">1<\/td>/.test(blk) && /<th scope="row">認定期間<\/th><td class="rcn">0<\/td><td class="rcn">1<\/td>/.test(blk), blk);
  t('欠けのある方の一覧（氏名は esc を通す・押すと詳細）', /data-miss-id="902">&lt;b&gt;見本 乙&lt;\/b&gt;<\/button>/.test(blk) && !/<b>見本 乙/.test(blk) && /66%（2\/3）|66%（4\/6）/.test(blk), blk);
  t('在籍と欠けのある方の数', /在籍 <b>3<\/b>名のうち、欠けのある方 <b>1<\/b>名/.test(blk));
  t('未入力の表示で表を上に置く', /html=\(typeof rcBlockHtml_==='function'\?rcBlockHtml_\(\):''\)\+missHtml\(\);/.test(JS));
  t('控えが無ければ表を出さない', env({ noBk: true }).rcBlockHtml_() === '');

  console.log('3. 画面だけ');
  t('札と表は印刷に出さない', /@media print\{\.tag\.rc,\.rc-sheet\{display:none !important\}\}/.test(CSS));

  console.log('4. メニューの札の控え');
  t('管理者: 人数と日付だけ', e.store.rm_rc_due === '{"v":1,"at":"2026-12-17","rc":true,"n":1}', e.store);
  for (const [nm, o] of [['事務所のアカウント', { role: 'office' }], ['ログインしていない', { login: false }], ['同意を読めない', { csFail: true }]]) {
    const x = env(o); x.rcAfterBk_(); await tick();
    t(nm + 'の時は書かない', x.store.rm_rc_due === undefined, x.store);
  }
  const xs = env({}); xs.SUFacility.ready = () => false; xs.rcAfterBk_(); await tick();
  t('施設情報を読めるまで書かない', xs.store.rm_rc_due === undefined);

  console.log('5. 数え直さない');
  const e2 = env(); e2.rcAfterBk_(); await tick();
  const s1 = e2.rcSummary_(); const s2 = e2.rcSummary_();
  t('同じ材料なら前の答え', s1 === s2);
  e2.bkRows = BK.slice(); t('控えを取り直したら数え直す', e2.rcSummary_() !== s1);

  console.log('6. 施設情報で項目を減らす');
  const e3 = env({ sec: { items: ['meds'] } });
  t('items: [meds] なら服薬の一覧だけ', /記録 0%/.test(e3.rcTagHtml_({ id: 902, active: true })) && /記録 100%/.test(e3.rcTagHtml_({ id: 901, active: true })));
  t('項目が1つも無ければ札も表も出さない', env({ sec: { items: [] } }).rcTagHtml_({ id: 901, active: true }) === '' && env({ sec: { items: [] } }).rcBlockHtml_() === '');
  t('施設情報の塊の名前 recordComplete', /recordComplete: function \(p\) \{ return p\.recordComplete; \}/.test(read('su-facility.js')));

  console.log('7. 重要事項の説明の日');
  t('編集画面に日付の欄', /fld\('disclosureDate','重要事項の説明の日',r\.disclosureDate,'date'\)/.test(JS));
  t('名簿の読み取りの写しが disclosureDate を返す', /'medicalInsurance','disabilityCert','guardianship','phone',\s*'disclosureDate',/.test(read('su-res-read.js')));
  t('計算の部品を画面の部品より前に読む', HTML.indexOf('src="rec-complete-calc.js?v=') > 0 && HTML.indexOf('src="rec-complete-calc.js?v=') < HTML.indexOf('src="resident-master-core.js?v='));

  console.log('8. メニューの札');
  const IX = read('index.html');
  t('メニューが計算・札の部品を読む（共通の作りの後）', IX.indexOf('src="su-tile-badge.js') < IX.indexOf('src="su-rc-badge.js') && IX.indexOf('src="rec-complete-calc.js') < IX.indexOf('src="su-rc-badge.js') && /SURcBadge\.start\(main\)/.test(IX) && /SURcBadge\.apply\(main\)/.test(IX));
  t('公開するファイル（.gitignore）', /^!\/rec-complete-calc\.js$/m.test(read('.gitignore')) && /^!\/su-rc-badge\.js$/m.test(read('.gitignore')));
  for (const [name, o, want] of [['管理者', { role: 'admin' }, true], ['事務所のアカウント', { role: 'office' }, false],
    ['現場の端末の管理者', { role: 'admin', field: true }, false], ['ログインしていない端末', { role: 'admin', login: false }, false]]) {
    const calls = [], kids = [];
    const tile = { getAttribute: (k) => (k === 'href' ? 'resident-master.html' : null), appendChild: (c) => kids.push(c) };
    const root = { querySelectorAll: (sel) => (sel === 'a.tile' ? [tile] : []) };
    const now = new Date(); const ymd = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + now.getDate()).slice(-2);
    const ctx = {
      setTimeout: () => 0, Date, Promise, JSON,
      localStorage: { getItem: (k) => (k === 'su_device_role' ? (o.field ? 'field' : null) : k === 'rm_rc_due' ? JSON.stringify({ v: 1, at: ymd, rc: true, n: 3 }) : null) },
      document: { readyState: 'complete', createElement: () => ({ className: '', textContent: '' }), addEventListener() {} },
      addEventListener() {}
    };
    ctx.window = ctx;
    ctx.SUMenu = { hasLogin: () => o.login !== false, loadAuth: () => Promise.resolve() };
    ctx.SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: o.role }),
      client: () => ({ rpc: (nm) => { calls.push(nm); return Promise.resolve({ data: null }); } }) };
    vm.createContext(ctx);
    vm.runInContext(read('rec-complete-calc.js'), ctx);
    vm.runInContext(read('su-tile-badge.js'), ctx);
    vm.runInContext(read('su-rc-badge.js'), ctx);
    ctx.SURcBadge.start(root); await tick(8);
    const ok = want ? calls.length === 0 && kids.length === 1 && kids[0].className === 'rcdue' && /^記録の欠け3人（/.test(kids[0].textContent)
      : calls.length === 0 && kids.length === 0;
    t(name + (want ? ': 口を呼ばず控えを読み、.due の無い札を1枚出す' : ': 出さない'), ok, { calls, kids });
  }

  console.log('\n9. 反証レビューの指摘（2026-12-17）');
  const allowed = (/\nvar ALLOWED_KEYS=\[[\s\S]*?\];/.exec(JS) || [''])[0];
  t('保存の許可の一覧（ALLOWED_KEYS）に disclosureDate がある（無いと編集画面の保存の最後で落ちる）', /'disclosureDate'/.test(allowed));
  const bulk = (/\nvar BULK_GROUPS=\[[\s\S]*?\n\];/.exec(JS) || [''])[0];
  t('一括編集の「保険・制度」に重要事項の説明の日（日付）がある', /\['disclosureDate','重要事項の説明の日','date'\]/.test(bulk));
  const guard = cutF(JS, 'applyDeviceGuard');
  t('端末の用途が変わった時に集計の写しと同意の記録を捨てる（rcPurge_）', /rcPurge_\(\)/.test(guard) && /rcMemo=\{bk:null/.test(cutF(JS, 'rcPurge_')) && /rcCs\.gen\+\+/.test(cutF(JS, 'rcPurge_')));
  t('同意は問い合わせた方だけに鍵を置く（問い合わせなかった方は確かめられない）', /cleanIds\(ids\)/.test(cutF(JS, 'rcConsentLoad_')));
  t('前の版の施設情報の控え（節を知らない）では札の控えを書かない', /sectionKnown\('recordComplete'\)/.test(cutF(JS, 'rcSaveDue_')));

  console.log('\n結果: ' + pass + ' 件合格 / ' + fail + ' 件失敗');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('例外: ' + (e && e.stack)); process.exit(1); });
