/* 施設情報の「その事業所がこの施設にあるか」（SUFacility.has）の試験（2026-12-13 代表者の決定「通所・訪問の無い施設も導入できるようにする」）
   守りたいこと:
     A 3つとも書いた施設は全部 true（今までどおり）
     B 通所・訪問を書いていない施設はその種類だけ false。施設は書いていなくても false にしない
     C 設定が読めていない端末・前の版の端末の控え（absent を持たない）は true（今までどおり出す）
     D 端末の控え（norm 済みの形）から起動しても、無い事業所を失わない
     E 無い事業所も office() は空の器・officeName() は一般名のまま（読む画面を壊さない）
     G 入居申込・調整の内部事業所・入居者マスタの行き先・この方の画面の帯の分かれ道を実際に動かす
     F 通所だけの画面の表（su-menu.js・resident-master-core.js・su-resident-hop.js）がそろっている（2026-12-13 構造の検品）
   架空データだけを使う。実行: node check/unit/facility_has_office_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const SAMPLE = JSON.parse(read('facility-profile.sample.json'));
const prof = (drop) => { const p = JSON.parse(JSON.stringify(SAMPLE)); p.offices = p.offices.filter(o => drop.indexOf(o.kind) < 0); return p; };

function load(cached, remote) {
  const store = {};
  if (cached !== undefined) store.su_facility_json_v1 = JSON.stringify(cached);
  const box = { console, JSON, Promise, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } } };
  if (remote !== undefined) box.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(remote) });
  box.window = box;
  vm.createContext(box);
  vm.runInContext(read('su-facility.js'), box);
  return { F: box.SUFacility, store };
}
const flush = () => new Promise(r => setTimeout(r, 0));

(async () => {
  console.log('A 3つとも書いた施設');
  { const { F } = load(prof([])); t('施設・訪問・通所とも true', F.has('施設') && F.has('訪問') && F.has('通所')); }

  console.log('B 書いていない事業所');
  { const { F } = load(prof(['通所'])); t('通所なしは has(通所) false', F.has('通所') === false); t('訪問・施設は true', F.has('訪問') && F.has('施設')); }
  { const { F } = load(prof(['訪問'])); t('訪問なしは has(訪問) false', F.has('訪問') === false && F.has('通所')); }
  { const { F } = load(prof(['訪問', '通所'])); t('施設だけは訪問・通所とも false', !F.has('訪問') && !F.has('通所') && F.has('施設')); }
  { const { F } = load(prof(['施設'])); t('施設を書いていなくても has(施設) は true（施設は数えない）', F.has('施設')); }

  console.log('C 読めていない・前の版の控え');
  { const { F } = load(undefined); t('設定が無い端末は全部 true', F.has('施設') && F.has('訪問') && F.has('通所')); }
  { const { F: F1, store } = load(undefined, prof(['通所'])); await flush(); await flush();
    const old = JSON.parse(store.su_facility_json_v1); delete old.absent;
    const { F } = load(old); t('前の版の控え（absent なし）は通所も true', F.has('通所') === true); }

  console.log('D 端末の控えから起動');
  { const { store } = load(undefined, prof(['通所'])); await flush(); await flush();
    const { F } = load(JSON.parse(store.su_facility_json_v1)); t('控えから起動しても通所なしを覚えている', F.has('通所') === false && F.has('訪問'));
    const c = JSON.parse(store.su_facility_json_v1); c.absent = ['施設', '居宅', '通所'];
    const { F: F2 } = load(c); t('控えの absent の知らない種類・施設は読まない', F2.has('施設') && F2.has('通所') === false); }
  { const { F, store } = load(prof([]), prof(['通所'])); await flush(); await flush();
    t('控えは3つ・届いた設定は通所なし → 届いた方に変わる', F.has('通所') === false && JSON.parse(store.su_facility_json_v1).absent.indexOf('通所') >= 0); }

  console.log('E 無い事業所の読み口');
  { const { F } = load(prof(['通所'])); const o = F.office('通所');
    t('office(通所) は空の器', o.kind === '通所' && o.name === '' && Array.isArray(o.aliases), o);
    t('officeName(通所) は一般名', F.officeName('通所') === '通所介護');
    t('section(daycareDays) は null', F.section('daycareDays') === null); }

  console.log('F 通所だけの画面の表がそろっている（メニュー・入居者マスタの行き先・この方の画面の帯）');
  {
    const menu = read('su-menu.js'), core = read('resident-master-core.js'), hop = read('su-resident-hop.js');
    const mt = (menu.match(/var OFFICE_OF = \{([\s\S]*?)\};/) || [])[1] || '';
    const fromMenu = [...mt.matchAll(/'([a-z0-9-]+\.html)': '通所'/g)].map(m => m[1]).sort();
    const fromCore = [...core.matchAll(/\{href:'([a-z0-9-]+\.html)'[^\n]*office:'通所'\}/g)].map(m => m[1]).sort();
    const fromHop = [...hop.matchAll(/\{ href: '([a-z0-9-]+\.html)'[^}]*kind: '通所' \}/g)].map(m => m[1]);
    t('メニューの表は デイ利用表・計画書', JSON.stringify(fromMenu) === JSON.stringify(['daycare-roster.html', 'training-plan.html']), fromMenu);
    t('入居者マスタの行き先の通所の印はメニューの表と同じ', JSON.stringify(fromCore) === JSON.stringify(fromMenu), fromCore);
    t('この方の画面の帯の通所の印はメニューの表にある画面だけ（帯に載る計画書）', fromHop.length === 1 && fromMenu.includes(fromHop[0]), fromHop);
  }

  console.log('G 画面の分かれ道を実際に動かす（入居申込・調整の内部事業所・入居者マスタの行き先・この方の画面の帯・2026-12-13 反証レビュー）');
  {
    const cutF = (src, name) => { const h = src.indexOf('function ' + name + '('); let i = src.indexOf('{', h), d = 0; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } } throw new Error(name); };
    const facOf = (absent) => absent === null ? undefined : ({ has: k => absent.indexOf(k) < 0, nameOf: k => ({ '訪問': '架空ひかり訪問', '通所': '架空ひかりデイ' }[k] || '') });
    /* 入居申込・調整 */
    const AF = read('admission-flow.html');
    const afRun = (absent) => {
      const b = { window: {} }; b.window.SUFacility = facOf(absent); vm.createContext(b);
      vm.runInContext([(AF.match(/var INTERNAL_CATS = \[[^\]]*\];/) || [''])[0], (AF.match(/var FAC_TOKEN_RE = [^\n]*;/) || [''])[0], cutF(AF, 'facFill'), cutF(AF, 'internalCats_'), cutF(AF, 'internalBtnText_'), 'this.c = internalCats_(); this.t = internalBtnText_();'].join('\n'), b);
      return { c: b.c, t: b.t };
    };
    const af3 = afRun([]), afDc = afRun(['通所']), afV = afRun(['訪問']), afNone = afRun(null);
    t('入居申込・調整: 3つそろった施設は内部事業所4つ・ボタンの文は今のまま', JSON.stringify(af3.c) === '["facility","homecare","daycare","kitchen"]' && af3.t === '＋ 内部事業所（施設現場・架空ひかり訪問・架空ひかりデイ・厨房）', af3);
    t('入居申込・調整: 通所なしは daycare を数えず、ボタンに通所の名前を出さない', JSON.stringify(afDc.c) === '["facility","homecare","kitchen"]' && afDc.t === '＋ 内部事業所（施設現場・架空ひかり訪問・厨房）', afDc);
    t('入居申込・調整: 訪問なしは homecare を数えない', JSON.stringify(afV.c) === '["facility","daycare","kitchen"]', afV);
    t('入居申込・調整: 施設情報の部品が無い時は4つとも（今までどおり）', afNone.c.length === 4, afNone);
    /* 入居者マスタの行き先 */
    const CORE = read('resident-master-core.js');
    const coreRun = (absent) => {
      const b = { window: {} }; b.window.SUFacility = facOf(absent); b.SUFacility = b.window.SUFacility; vm.createContext(b);
      vm.runInContext([(CORE.match(/var APP_LINKS=\[[\s\S]*?\n\];/) || [''])[0], cutF(CORE, 'appLinkShown'), 'this.h = APP_LINKS.filter(appLinkShown).map(function (a) { return a.href; });'].join('\n'), b);
      return b.h;
    };
    const c3 = coreRun([]), cDc = coreRun(['通所']);
    t('入居者マスタの行き先: 3つそろった施設は8つとも', c3.length === 8 && c3.includes('daycare-roster.html') && c3.includes('training-plan.html'), c3);
    t('入居者マスタの行き先: 通所なしはデイ利用表と計画書だけ出さない', cDc.length === 6 && !cDc.includes('daycare-roster.html') && !cDc.includes('training-plan.html'), cDc);
    t('入居者マスタの行き先: 施設情報の部品が無い時は8つとも', coreRun(null).length === 8);
    /* この方の画面の帯 */
    const hopRun = (absent) => {
      const store = {};
      const b = { localStorage: { getItem: k => store[k] || null }, document: { documentElement: { hasAttribute: () => false } }, console };
      b.window = b; if (absent !== null) b.SUFacility = facOf(absent); vm.createContext(b);
      vm.runInContext(read('su-resident-hop.js'), b);
      return b.SUResHop.targets('resident-master.html', 'm001', '架空 花子', false).map(x => x.href.split('?')[0]);
    };
    t('この方の画面: 3つそろった施設は計画書が出る', hopRun([]).includes('training-plan.html'), hopRun([]));
    t('この方の画面: 通所なしは計画書だけ出さない', !hopRun(['通所']).includes('training-plan.html') && hopRun(['通所']).length === hopRun([]).length - 1, hopRun(['通所']));
    t('この方の画面: 施設情報の部品が無い時は計画書が出る', hopRun(null).includes('training-plan.html'));
  }

  console.log(`\n────────── 合計: ${pass} 件成功 / ${fail} 件失敗 ──────────`);
  process.exit(fail ? 1 : 0);
})();
