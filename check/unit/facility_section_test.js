/* 施設情報の「画面ごとの設定の塊」（SUFacility.section）の試験（2026-11-02・品質改善 第3期 便3）
   守りたいこと:
     A 書いていなければ null（画面は今までの既定のまま動く）
     B scheduleColors は最上位、committeeDefaults は corpSettings の中から読む。返すのは写し（書き換えても元は変わらない）
     C 名前の一覧に無い名前・塊でない値（文字・数）・大きすぎる塊は null
     D 端末の控え（読めた設定を norm した形）から起動しても、塊を失わない
     E mealTimes・mealForms（便8）も最上位から読み、書いていなければ null・控えから起動しても残る
   架空データだけを使う。実行: node check/unit/facility_section_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const SAMPLE_SRC = read('facility-profile.sample.json');
function prof(edit) { const p = JSON.parse(SAMPLE_SRC); delete p.scheduleColors; delete p.mealTimes; delete p.mealForms; delete p.daycareNotes; if (p.corpSettings) delete p.corpSettings.committeeDefaults; edit(p); return p; }

/* 実物の su-facility.js を読む。cached は端末の控えの中身、remote は facility-profile.json の中身 */
function load(cached, remote) {
  const store = {};
  if (cached !== undefined) store.su_facility_json_v1 = JSON.stringify(cached);
  const box = { console, JSON, Promise,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } } };
  if (remote !== undefined) box.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(remote) });
  box.window = box;
  vm.createContext(box);
  vm.runInContext(read('su-facility.js'), box);
  return { F: box.SUFacility, store };
}
const flush = () => new Promise(r => setTimeout(r, 0));

(async () => {
  console.log('A 書いていない時');
  { const { F } = load(prof(() => {})); t('scheduleColors は null', F.section('scheduleColors') === null); t('committeeDefaults は null', F.section('committeeDefaults') === null); }
  { const { F } = load(undefined); t('設定が無い端末でも null で例外を出さない', F.section('scheduleColors') === null); }

  console.log('B 読む場所と写し');
  const COL = { visit: { time: '#112233', body: '#445566' } }, CMT = [{ code: 'x1', name: '見本の委員会' }];
  { const { F } = load(prof(p => { p.scheduleColors = COL; p.corpSettings = Object.assign({}, p.corpSettings, { committeeDefaults: CMT }); }));
    const a = F.section('scheduleColors');
    t('scheduleColors を最上位から読む', a && a.visit && a.visit.time === '#112233', a);
    a.visit.time = '#000000';
    t('返すのは写し（書き換えても次の読みは元のまま）', F.section('scheduleColors').visit.time === '#112233');
    const c = F.section('committeeDefaults');
    t('committeeDefaults を corpSettings の中から読む', Array.isArray(c) && c[0].code === 'x1', c);
    t('法人設定の既存の読み口は変わらない', typeof F.corpSettings().homeGuidelineName === 'string');
  }
  { const { F } = load(prof(p => { p.committeeDefaults = CMT; }));
    t('最上位に置いた committeeDefaults は読まない（法人設定の中だけ）', F.section('committeeDefaults') === null); }

  console.log('C 読まないもの');
  { const { F } = load(prof(p => { p.scheduleColors = COL; p.offices2 = { a: 1 }; }));
    t('名前の一覧に無い名前は null', F.section('offices2') === null && F.section('') === null && F.section(null) === null);
    t('組み込みの名前（toString 等）も null', F.section('toString') === null && F.section('hasOwnProperty') === null); }
  { const { F } = load(prof(p => { p.scheduleColors = '#FFFF00'; })); t('文字は塊でないので null', F.section('scheduleColors') === null); }
  { const { F } = load(prof(p => { p.scheduleColors = 5; })); t('数は塊でないので null', F.section('scheduleColors') === null); }
  { const big = {}; for (let i = 0; i < 4000; i++) big['k' + i] = '#ABCDEF'; const { F } = load(prof(p => { p.scheduleColors = big; }));
    t('大きすぎる塊（5万字超）は null', F.section('scheduleColors') === null); }

  console.log('D 端末の控えから起動');
  { const raw = prof(p => { p.scheduleColors = COL; p.corpSettings = Object.assign({}, p.corpSettings, { committeeDefaults: CMT }); });
    const first = load(undefined, raw); await flush(); await flush();
    t('読めた設定を控えに書く', !!first.store.su_facility_json_v1);
    const second = load(JSON.parse(first.store.su_facility_json_v1));
    const a = second.F.section('scheduleColors'), c = second.F.section('committeeDefaults');
    t('控えから起動しても scheduleColors が残る', a && a.visit && a.visit.body === '#445566', a);
    t('控えから起動しても committeeDefaults が残る', Array.isArray(c) && c.length === 1, c); }

  console.log('E 食事の時刻・食事形態の名前（便8）');
  { const { F } = load(prof(() => {})); t('mealTimes・mealForms は書いていなければ null', F.section('mealTimes') === null && F.section('mealForms') === null); }
  { const MT = { breakfast: '07:30', lunch: '11:45', snack: '15:00', dinner: '18:00' }, MF = { main: { normal: '見本の主食' } };
    const raw = prof(p => { p.mealTimes = MT; p.mealForms = MF; });
    const { F } = load(raw);
    const a = F.section('mealTimes'), b = F.section('mealForms');
    t('mealTimes を最上位から読む', a && a.breakfast === '07:30' && a.dinner === '18:00', a);
    t('mealForms を最上位から読む', b && b.main && b.main.normal === '見本の主食', b);
    const first = load(undefined, raw); await flush(); await flush();
    const second = load(JSON.parse(first.store.su_facility_json_v1));
    t('控えから起動しても mealTimes・mealForms が残る', (second.F.section('mealTimes') || {}).lunch === '11:45' && ((second.F.section('mealForms') || {}).main || {}).normal === '見本の主食'); }
  { const { F } = load(prof(p => { p.daycareNotes = { x: '見本の文' }; })); t('daycareNotes（便10）を最上位から読む', (F.section('daycareNotes') || {}).x === '見本の文'); }
  { const { F } = load(prof(() => {})); t('daycareNotes は書いていなければ null', F.section('daycareNotes') === null); }
  { const { F } = load(prof(p => { p.accidentReport = { officeNames: { 施設: '見本ホーム事業所' } }; })); t('accidentReport（事故報告書・2026-11-28）を最上位から読む', ((F.section('accidentReport') || {}).officeNames || {})['施設'] === '見本ホーム事業所'); }
  { const { F } = load(prof(() => {})); t('accidentReport は書いていなければ null', F.section('accidentReport') === null); }
  { /* 事故報告書の画面（fac_）と同じつなぎ方: get() と section('accidentReport') を calc の facOf に渡す */
    const AC = require(path.join(ROOT, 'accident-report-calc.js'));
    const { F } = load(prof(p => { p.offices = p.offices.filter(o => o.kind !== '通所'); p.accidentReport = { officeNames: { 施設: '見本ホーム事業所', 通所: '見本デイ事業所' }, officeAddresses: { 訪問: '見本町１－２－３' } }; }));
    const f = AC.facOf(F.get(), F.section('accidentReport'));
    t('事故報告書のつなぎ: 施設の名前と訪問の所在地は様式の書き方・訪問の名前は formalName のまま', f.offices['施設'].name === '見本ホーム事業所' && f.offices['訪問'].address === '見本町１－２－３' && f.offices['訪問'].name === F.get().offices[1].formalName, f.offices);
    t('事故報告書のつなぎ: get() が空で埋めた通所には様式の名前を当てない', f.offices['通所'].name === '', f.offices['通所']); }
  { const { F } = load(prof(p => { p.mealTimes = '08:00'; })); t('文字の mealTimes は null', F.section('mealTimes') === null); }
  /* 貼り薬カレンダーの薬の名前と貼る場所（代表者の決定 2026-11-13）。形の確かめは画面（check/unit/patch_config_test.js） */
  { const { F } = load(prof(p => { p.patchCalendar = { drug: '見本テープ', sites: [{ name: '見本の左' }, { name: '見本の右' }] }; }));
    const v = F.section('patchCalendar');
    t('patchCalendar を最上位から読む', v && v.drug === '見本テープ' && v.sites.length === 2 && v.sites[1].name === '見本の右', v); }
  { const { F } = load(prof(() => {})); t('patchCalendar は書いていなければ null', F.section('patchCalendar') === null); }
  { const raw = prof(p => { p.patchCalendar = { drug: '見本テープ' }; });
    const first = load(undefined, raw); await flush(); await flush();
    const second = load(JSON.parse(first.store.su_facility_json_v1));
    t('控えから起動しても patchCalendar が残る', (second.F.section('patchCalendar') || {}).drug === '見本テープ'); }
  { const s = JSON.parse(SAMPLE_SRC); t('見本には patchCalendar そのものは書かない（撮影で見本が配られても紙が変わらない）・書き方の説明はある',
    !('patchCalendar' in s) && typeof s._notePatchCalendar === 'string' && /drug/.test(s._notePatchCalendar) && /sites/.test(s._notePatchCalendar)); }
  /* デイ利用表の外部の利用者の区画（2026-11-17 D-02）。形の確かめは画面（check/unit/daycare_outside_test.js） */
  { const { F } = load(prof(p => { p.daycareOutside = { label: '外部' }; })); t('daycareOutside を最上位から読む', (F.section('daycareOutside') || {}).label === '外部'); }
  { const { F } = load(prof(() => {})); t('daycareOutside は書いていなければ null', F.section('daycareOutside') === null); }
  { const raw = prof(p => { p.daycareOutside = { label: '外部' }; });
    const first = load(undefined, raw); await flush(); await flush();
    const second = load(JSON.parse(first.store.su_facility_json_v1));
    t('控えから起動しても daycareOutside が残る', (second.F.section('daycareOutside') || {}).label === '外部'); }
  { const s = JSON.parse(SAMPLE_SRC); t('見本には daycareOutside そのものは書かない（撮影で見本が配られても紙が変わらない）・書き方の説明はある',
    !('daycareOutside' in s) && typeof s._noteDaycareOutside === 'string' && /label/.test(s._noteDaycareOutside)); }
  { const s = JSON.parse(SAMPLE_SRC); t('見本に mealTimes・mealForms の書き方がある', s.mealTimes && s.mealTimes.breakfast === '08:00' && s.mealForms && s.mealForms.main && s.mealForms.side); }

  console.log('G 前の版の端末の控え（後から足した塊を知らない）では、その塊を「まだ分からない」とする（送迎表・2026-12-08）');
  {
    const fresh = load(undefined, prof(p => { p.daycareTransport = { use: false }; })); await flush(); await flush();
    t('読めた設定では daycareTransport が分かる', fresh.F.sectionKnown('daycareTransport') === true && (fresh.F.section('daycareTransport') || {}).use === false);
    const cache = JSON.parse(fresh.store.su_facility_json_v1);
    t('控えに知っている塊の名前（secKeys）を残す', Array.isArray(cache.secKeys) && cache.secKeys.indexOf('daycareTransport') >= 0);
    const again = load(cache); t('新しい控えから起動しても分かる', again.F.sectionKnown('daycareTransport') === true && (again.F.section('daycareTransport') || {}).use === false);
    const old = JSON.parse(JSON.stringify(cache)); delete old.secKeys; delete old.secUnknown; delete old.sections.daycareTransport;
    const st = load(old);   // 前の版の控え・設定はまだ届かない
    t('前の版の控えだけの間は daycareTransport を分からないとする', st.F.ready() === true && st.F.sectionKnown('daycareTransport') === false);
    t('前の版の控えに入っていた塊は分かる', st.F.sectionKnown('daycareNotes') === ('daycareNotes' in old.sections));
    const st2 = load(old, prof(p => { p.daycareTransport = { use: false }; })); await flush(); await flush();
    t('設定が届けば分かる', st2.F.sectionKnown('daycareTransport') === true && (st2.F.section('daycareTransport') || {}).use === false);
    t('一覧に無い名前・読めていない時は false', fresh.F.sectionKnown('nope') === false && load(undefined).F.sectionKnown('daycareTransport') === false);
  }

  console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})();
