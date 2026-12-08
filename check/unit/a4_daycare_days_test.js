/* 入居者マスタの A4 様式とフェイスシートの「デイ利用日」の曜日（2026-12-08 新設・本人指示「施設情報で変えられない前提は設定へ移す」）。
   並べる曜日は施設情報の通所の営業曜日（SUFacility.section('daycareDays')）から作る。読み方はデイ利用表の dcrDays_ と同じ決まり。
     1 入居者マスタとフェイスシートの曜日の読み方（a4DcDays_）・記録の畳み方（a4BuildDayMap）・画面の出し方（dayUseHtml）は一字一句同じ
     2 a4DcDays_ はどんな施設情報の値でもデイ利用表の dcrDays_ と同じ答え
     3 記録は7曜日とも控え、出すのは営業曜日だけ（日曜営業なら日曜の時間帯が出る・月〜土の施設では日曜の予定は出ない＝今までどおり）
     4 A4 様式の欄は6つのまま（営業曜日が7日の時だけ7つ・6日より少ない時は残りを空の欄）
   実行: node check/unit/a4_daycare_days_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const RM = fs.readFileSync(path.join(ROOT, 'resident-master.js'), 'utf8');
const FS = fs.readFileSync(path.join(ROOT, 'facesheet.html'), 'utf8');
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
    'function a4DaysFor(r){ return r; }', 'var A4_UNK_WHY={};', cutF(src, 'dayUseHtml'),
    'this.f=a4DcDays_; this.m=a4BuildDayMap; this.h=function(info){ a4DayMap={}; return dayUseHtml(info); };'].join('\n'), b);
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
t('月〜土の施設で日曜だけの方は何も出ない（今までどおり空欄）', def.h({ state: 'ok', days: def.m(onlySun).byMid.R2.days }) === '');

console.log('\n— 4. A4 様式の欄 —');
const body = cutF(RM, 'renderA4');
t('欄の数は Math.max(6, 営業曜日の数)', /a4DcN=Math\.max\(6,a4Dc\.length\)/.test(body));
t('欄の見出しは営業曜日の名前（A4_DOW_JA[曜日]）を esc に通す', /esc\(A4_DOW_JA\[a4d\]\)/.test(body));
t('時間帯は営業曜日の記録（dayArr[曜日]）', /dayArr\[a4d\]/.test(body));

console.log(`\n${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
