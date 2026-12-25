/* 入居者マスタの A4 様式とフェイスシートの「デイ利用日」の曜日（2026-12-08 新設・本人指示「施設情報で変えられない前提は設定へ移す」）。
   並べる曜日は施設情報の通所の営業曜日（SUFacility.section('daycareDays')）から作る。読み方はデイ利用表の dcrDays_ と同じ決まり。
     1 入居者マスタとフェイスシートの曜日の読み方（a4DcDays_）・記録の畳み方（a4BuildDayMap）・画面の出し方（dayUseHtml）は一字一句同じ
     2 a4DcDays_ はどんな施設情報の値でもデイ利用表の dcrDays_ と同じ答え
     3 記録は7曜日とも控え、出すのは営業曜日だけ（日曜営業なら日曜の時間帯が出る・月〜土の施設では日曜の予定は出ない＝今までどおり）
     4 A4 様式の欄は6つのまま（営業曜日が7日の時だけ7つ・6日より少ない時は残りを空の欄）
   実行: node check/unit/a4_daycare_days_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { readFacesheet } = require('../facesheet-page.cjs');
const ROOT = path.join(__dirname, '..', '..');
const RM = require('../master-page.cjs').masterJs();   /* 2026-12-12 に部品へ分けた。順につなぐと分ける前の resident-master.js と同じ文字 */
const FS = readFacesheet(path.join(ROOT, 'facesheet.html'));
const DCR = fs.readFileSync(path.join(ROOT, 'daycare-roster.html'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
function cutF(src, name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つかりません: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
  throw new Error('関数の終わりが見つかりません: ' + name);
}
const line = (src, re) => { const m = re.exec(src); if (!m) throw new Error('行が見つかりません: ' + re); return m[0]; };
const RE_DOW = /var A4_DOW_JA=\[[^\]]*\];/, RE_DEF = /var A4_DC_DAYS_DEFAULT=\[[^\]]*\];/;
function box(section) {
  const b = { Array, String, Number, Math, JSON, Object, Date, window: { SUFacility: { section: (n) => (n === 'daycareDays' ? section : null) } } };
  b.SUFacility = b.window.SUFacility;
  vm.createContext(b);
  return b;
}
function load(src, section) {
  const b = box(section);
  vm.runInContext([line(src, RE_DOW), line(src, RE_DEF), cutF(src, 'a4DcDays_'), cutF(src, 'a4NmKey'), cutF(src, 'a4HM'), cutF(src, 'a4BuildDayMap'),
    'function esc(s){return String(s);}', 'var a4DayMap=null, a4DayFailAt=0;',
    cutF(src, 'a4DaysFor'), 'var A4_UNK_WHY={fetch:"",name:""};', cutF(src, 'dayUseHtml'),
    'this.f=a4DcDays_; this.m=a4BuildDayMap; this.h=function(info){ a4DayMap={}; var keep=a4DaysFor; a4DaysFor=function(){return info;}; try{ return dayUseHtml(info); } finally { a4DaysFor=keep; } };',
    'this.show=function(db,r){ a4DayMap=a4BuildDayMap(db); return dayUseHtml(r); };'].join('\n'), b);
  return b;
}
function dcr(section) {
  const b = box(section);
  vm.runInContext([line(DCR, /const DAYS_JA = \['月', '火', '水', '木', '金', '土', '日'\];/), line(DCR, /const DCR_DAYS_DEFAULT = \[0, 1, 2, 3, 4, 5\];/),
    cutF(DCR, 'dcrDays_'), 'this.f = dcrDays_;'].join('\n'), b);
  return b.f();
}

console.log('\n— 1. 入居者マスタとフェイスシートで一字一句同じ —');
t('曜日の名前の並び（A4_DOW_JA）', line(RM, RE_DOW) === line(FS, RE_DOW));
t('既定の曜日（A4_DC_DAYS_DEFAULT）', line(RM, RE_DEF) === line(FS, RE_DEF));
for (const n of ['a4DcDays_', 'a4BuildDayMap', 'dayUseHtml']) t(n, cutF(RM, n) === cutF(FS, n));

console.log('\n— 2. デイ利用表と同じ答え —');
const CASES = [
  undefined, null, [], ['月', '火', '水', '木', '金', '土'], ['月', '火', '水', '木', '金', '日'], ['日', '月', '水'],
  ['月', '火', '水', '木', '金', '土', '日'], ['月', '月'], ['月', 'X'], ['月', 3], 'あ', { a: 1 }, [' 火 ', '木'],
  ['月', '火', '水', '木', '金', '土', '日', '月'], ['土'],
];
for (const c of CASES) {
  const a = JSON.stringify(load(RM, c).f()), b = JSON.stringify(dcr(c));
  t('施設情報の値 ' + JSON.stringify(c) + ' → 入居者マスタ ' + a + '・デイ利用表 ' + b, a === b);
}

console.log('\n— 3. 記録は7曜日とも控え、出すのは営業曜日だけ —');
const ev = (dow, s, e) => ({ serviceType: 'daycare', dayOfWeek: dow, startTime: s, endTime: e });
const db = { residents: [{ masterId: 'R1', name: '架空 一郎', events: [ev(0, '09:00', '15:30'), ev(5, '10:00', '12:00'), ev(6, '09:30', '16:00')] }] };
const def = load(RM, undefined), sun = load(RM, ['月', '火', '水', '木', '金', '日']);
const rec = def.m(db).byMid.R1;
t('7曜日とも控える（日曜は 9.5-16）', rec && rec.days.length === 7 && rec.days[6] === '9.5-16', rec && rec.days);
const hDef = def.h({ state: 'ok', days: rec.days }), hSun = sun.h({ state: 'ok', days: rec.days });
t('月〜土の施設: 月と土が出て日曜は出ない（今までどおり）', hDef.includes('月 <b>9-15.5</b>') && hDef.includes('土 <b>10-12</b>') && !hDef.includes('日 <b>'), hDef);
t('日曜営業・土曜休みの施設: 日曜が出て土曜は出ない', hSun.includes('日 <b>9.5-16</b>') && !hSun.includes('土 <b>'), hSun);
const onlySun = { residents: [{ masterId: 'R2', name: '架空 二郎', events: [ev(6, '09:00', '12:00')] }] };
t('月〜土の施設で日曜だけの方は通所索引に入らず、何も出ない（今までどおり）', !def.m(onlySun).byMid.R2 && def.show(onlySun, { id: 'R2', name: '架空 二郎' }) === '');

console.log('\n— 3b. 月〜土の施設では、引く行・重複の判定・未確認が直す前と同じ（2026-12-08 反証レビュー high）—');
{
  const { execSync } = require('child_process');
  let OLD = null;
  try { OLD = execSync('git show 3d3557a:resident-master.js', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 }); } catch (e) { OLD = null; }
  if (!OLD) t('直す前の版（3d3557a）が読めない（浅い取得の時は飛ばさずに失敗にする）', false);
  else {
    const loadOld = () => { const b = box(undefined); vm.runInContext([line(OLD, /var A4_DOW_JA=\[[^\]]*\];/), cutF(OLD, 'a4NmKey'), cutF(OLD, 'a4HM'), cutF(OLD, 'a4BuildDayMap'),
      'function esc(s){return String(s);}', 'var a4DayMap=null, a4DayFailAt=0;', cutF(OLD, 'a4DaysFor'), 'var A4_UNK_WHY={fetch:"",name:""};', cutF(OLD, 'dayUseHtml'),
      'this.show=function(db,r){ a4DayMap=a4BuildDayMap(db); return dayUseHtml(r); };'].join('\n'), b); return b; };
    const o = loadOld(), n = load(RM, undefined), nf = load(FS, undefined);
    const row = (mid, name, evs) => ({ masterId: mid, name, events: evs });
    const SC = [
      ['A 同じ利用者Noの行が2つ（月曜の行と日曜だけの行）', [row('R1', '架空 一郎', [ev(0, '09:00', '15:00')]), row('R1', '架空 一郎', [ev(6, '09:00', '12:00')])], { id: 'R1', name: '架空 一郎' }],
      ['B 利用者No無しの同じ氏名が2行（水曜の行と日曜だけの行）', [row(null, '架空 二郎', [ev(2, '09:00', '15:00')]), row(null, '架空 二郎', [ev(6, '09:00', '12:00')])], { id: 'X9', name: '架空 二郎' }],
      ['D 利用者No付きの日曜だけの行と、利用者No無しの火曜の行', [row('R5', '架空 五郎', [ev(6, '09:00', '12:00')]), row(null, '架空 五郎', [ev(1, '09:00', '15:00')])], { id: 'R5', name: '架空 五郎' }],
      ['E 同じ利用者Noで日曜だけの行が先', [row('R6', '架空 六郎', [ev(6, '09:00', '12:00')]), row('R6', '架空 六郎', [ev(1, '09:00', '15:00')])], { id: 'R6', name: '架空 六郎' }],
      ['F 日曜だけの方', [row('R7', '架空 七郎', [ev(6, '09:00', '12:00')])], { id: 'R7', name: '架空 七郎' }],
      ['G 平日と日曜の両方の行', [row('R8', '架空 八郎', [ev(0, '09:00', '15:00'), ev(6, '09:00', '12:00')])], { id: 'R8', name: '架空 八郎' }],
    ];
    for (const [nm, rows, r] of SC) {
      const a = o.show({ residents: rows }, r), b = n.show({ residents: rows }, r), c = nf.show({ residents: rows }, r);
      t(nm + ' → 直す前 ' + JSON.stringify(a) + '・入居者マスタ ' + JSON.stringify(b) + '・フェイスシート ' + JSON.stringify(c), a === b && a === c);
    }
    /* 日曜営業・土曜休みの施設では、土曜だけの行が通所の無い行と同じ扱いになる（重複を作らない） */
    const s = load(RM, ['月', '火', '水', '木', '金', '日']);
    const sat = [row('R9', '架空 九郎', [ev(1, '09:00', '15:00')]), row('R9', '架空 九郎', [ev(5, '09:00', '12:00')])];
    t('日曜営業の施設: 同じ利用者Noで土曜だけの行があっても火曜が出る（未確認にしない）', s.show({ residents: sat }, { id: 'R9', name: '架空 九郎' }) === '<span>火 <b>9-15</b></span>', s.show({ residents: sat }, { id: 'R9', name: '架空 九郎' }));
    const sunOnly = [row('R10', '架空 十郎', [ev(6, '09:00', '12:00')])];
    t('日曜営業の施設: 日曜だけの方は日曜が出る', s.show({ residents: sunOnly }, { id: 'R10', name: '架空 十郎' }) === '<span>日 <b>9-12</b></span>');
    t('組み立てた時の営業曜日を控える（dc）', def.m({ residents: [] }).dc === '0,1,2,3,4,5' && s.m({ residents: [] }).dc === '0,1,2,3,4,6');
    t('a4EnsureDayMap は控えの営業曜日が今と違えば取り直す（2画面とも）', [RM, FS].every((src) => /if\(a4DayMap&&a4DayMap\.dc===a4DcDays_\(\)\.join\(\)\)\{ age=now-a4DayMap\.at;/.test(cutF(src, 'a4EnsureDayMap'))));
  }
}

console.log('\n— 4. A4 様式の欄 —');
const body = cutF(RM, 'renderA4');
const cellsSrc = body.slice(body.indexOf('  /* 欄の数は様式の6つのまま'), body.indexOf('  /* ★「治療中の病気」'));
function cells(section, unk, arr) {
  const b = load(RM, section);
  vm.runInContext('var a4DayTxt=function(s){return esc(s).replace(/-/g,"<i class=\\"hy\\">-</i>");};var dayUnk=' + unk + ', dayArr=' + JSON.stringify(arr) + ';\n' + cellsSrc + '\nthis.c=dayCells;', b);
  return [...b.c.matchAll(/<span class="a4-day-h">([^<]*)<\/span><span class="a4-day-v">(.*?)<\/span><\/div>/g)].map((m) => [m[1], m[2].replace(/<i class="hy">-<\/i>/g, '-')]);
}
const ARR = ['9-15', '', '', '', '', '10-12', '9.5-16'];
const cDef = cells(undefined, false, ARR), cSun = cells(['月', '火', '水', '木', '金', '日'], false, ARR), c3 = cells(['月', '水', '金'], false, ARR), c7 = cells(['月', '火', '水', '木', '金', '土', '日'], false, ARR);
t('月〜土の施設: 6つの欄・月〜土・土は 10-12（日曜は出ない）', JSON.stringify(cDef) === JSON.stringify([['月', '9-15'], ['火', ''], ['水', ''], ['木', ''], ['金', ''], ['土', '10-12']]), cDef);
t('日曜営業・土曜休み: 6つの欄・月火水木金日・日は 9.5-16', JSON.stringify(cSun) === JSON.stringify([['月', '9-15'], ['火', ''], ['水', ''], ['木', ''], ['金', ''], ['日', '9.5-16']]), cSun);
t('3日営業: 欄は6つのまま・残りは見出しの無い空の欄', c3.length === 6 && JSON.stringify(c3.slice(0, 3).map((x) => x[0])) === '["月","水","金"]' && c3.slice(3).every((x) => x[0] === '' && x[1] === ''), c3);
t('7日営業: 欄は7つ', c7.length === 7 && c7[6][0] === '日' && c7[6][1] === '9.5-16', c7);
t('未確認の時は営業曜日の欄に ? （空の欄は空のまま）', cells(['月', '水', '金'], true, null).every((x, i) => (i < 3 ? x[1] === '?' : x[1] === '')));

console.log(`\n${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
