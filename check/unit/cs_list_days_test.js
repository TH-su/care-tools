/* 週間計画の利用者一覧（横断一覧）の通所の曜日の列（2026-12-08 新設・本人指示「施設情報で変えられない前提は設定へ移す」）。
   列にする曜日は施設情報の通所の営業曜日（SUFacility.section('daycareDays')）から作る。読み方はデイ利用表の dcrDays_ と同じ決まり。
     1 週間計画の csDcDays_ とデイ利用表の dcrDays_ は、どんな施設情報の値でも同じ答えを返す（片方だけ変えたら落ちる）
     2 書いていない・崩れている時は月〜土（今の6列）
     3 利用曜日の真偽は列の曜日に合わせる（日曜営業なら日曜の予定に○・営業曜日でない土曜の予定は出さない）
     4 既定（月〜土）の施設では見出しを触らない（同じ文字なら何もしない）・違う時は「負担限度額」の前に並べ直す
   実行: node check/unit/cs_list_days_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const CS = fs.readFileSync(path.join(ROOT, 'care-schedule.html'), 'utf8');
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
function box(section) {
  const b = { Array, String, Number, Math, JSON, window: { SUFacility: { section: (n) => (n === 'daycareDays' ? section : null) } } };
  b.SUFacility = b.window.SUFacility;
  vm.createContext(b);
  return b;
}
function csDays(section) {
  const b = box(section);
  vm.runInContext([line(CS, /const DAYS_JA\s*= \['月','火','水','木','金','土','日'\];/), line(CS, /const CS_DC_DAYS_DEFAULT = \[0, 1, 2, 3, 4, 5\];/),
    cutF(CS, 'csDcDays_'), cutF(CS, 'residentDaycareDays_'), 'this.f = csDcDays_; this.r = residentDaycareDays_;'].join('\n'), b);
  return b;
}
function dcrDays(section) {
  const b = box(section);
  vm.runInContext([line(DCR, /const DAYS_JA = \['月', '火', '水', '木', '金', '土', '日'\];/), line(DCR, /const DCR_DAYS_DEFAULT = \[0, 1, 2, 3, 4, 5\];/),
    cutF(DCR, 'dcrDays_'), 'this.f = dcrDays_;'].join('\n'), b);
  return b.f();
}

console.log('\n— 1. デイ利用表と同じ答え —');
const CASES = [
  undefined, null, [], ['月', '火', '水', '木', '金', '土'], ['月', '火', '水', '木', '金', '日'], ['日', '月', '水'],
  ['月', '火', '水', '木', '金', '土', '日'], ['月', '月'], ['月', 'X'], ['月', 3], 'あ', { a: 1 }, [' 火 ', '木'],
  ['月', '火', '水', '木', '金', '土', '日', '月'], ['土'],
];
for (const c of CASES) {
  const a = JSON.stringify(csDays(c).f()), b = JSON.stringify(dcrDays(c));
  t('施設情報の値 ' + JSON.stringify(c) + ' → 週間計画 ' + a + '・デイ利用表 ' + b, a === b);
}

console.log('\n— 2. 既定は月〜土 —');
t('書いていない時は [0..5]', JSON.stringify(csDays(undefined).f()) === '[0,1,2,3,4,5]');
t('崩れている時（同じ曜日が2つ）は [0..5]', JSON.stringify(csDays(['月', '月']).f()) === '[0,1,2,3,4,5]');
t('日曜営業・土曜休みは [0,1,2,3,4,6]', JSON.stringify(csDays(['月', '火', '水', '木', '金', '日']).f()) === '[0,1,2,3,4,6]');

console.log('\n— 3. 利用曜日の真偽は列の曜日に合わせる —');
const b = csDays(null);
const ev = (dow) => ({ serviceType: 'daycare', dayOfWeek: dow });
const res = { events: [ev(0), ev(5), ev(6), { serviceType: 'visit', dayOfWeek: 1 }] };
t('既定（列を渡さない）は今までどおり月〜土の6つ・日曜は出さない', JSON.stringify(b.r(res)) === JSON.stringify([true, false, false, false, false, true]), b.r(res));
t('日曜営業・土曜休みの列では日曜に○・土曜は出さない', JSON.stringify(b.r(res, [0, 1, 2, 3, 4, 6])) === JSON.stringify([true, false, false, false, false, true]) && b.r(res, [0, 1, 2, 3, 4, 6]).length === 6, b.r(res, [0, 1, 2, 3, 4, 6]));
t('7日営業の列は7つ', JSON.stringify(b.r(res, [0, 1, 2, 3, 4, 5, 6])) === JSON.stringify([true, false, false, false, false, true, true]));
t('訪問の予定は○にしない', !b.r({ events: [{ serviceType: 'visit', dayOfWeek: 1 }] })[1]);

console.log('\n— 4. 見出し —');
const head = cutF(CS, 'csDcDayHead_');
t('同じ文字なら何もしない（既定の施設は見出しを触らない）', /if \(ths\.map\(th => th\.textContent\)\.join\(''\) === want\.join\(''\)\) return;/.test(head));
t('並べ直す時は最後の曜日の列の次（負担限度額）の前に入れる', /nextElementSibling/.test(head) && /insertBefore\(th, before\)/.test(head));
t('列が1つも無い時は負担割合の次（4つ目）に入れる（通所の列を外した後に戻す時）', /: \(tr\.children\[3\] \|\| null\)/.test(head));
t('文字は textContent で入れる（innerHTML に入れない）', /th\.textContent = lb/.test(head) && !/innerHTML/.test(head));
const render = cutF(CS, 'renderResidentListTable');
t('一覧を描く時に営業曜日を読み、見出し・行・空行・合計行に同じ列を使う',
  /const dcDays = \(csHasDaycare_\(\) \|\| list\.some\(r => \(\(r && r\.events\) \|\| \[\]\)\.some\(ev => ev && ev\.serviceType === 'daycare'\)\)\) \? csDcDays_\(\) : \[\];/.test(render) && /csDcDayHead_\(dcDays\)/.test(render) && /residentDaycareDays_\(res, dcDays\)/.test(render)
  && /colspan="\$\{9 \+ dcDays\.length\}"/.test(render) && /colspan="\$\{7 \+ dcDays\.length\}"/.test(render));
t('凡例は既定の施設では今の文（月〜土＝通所(デイ)利用日に○。）のまま', /\(dcDefault \? '月〜土' : /.test(render) && /'＝通所\(デイ\)利用日に○。'/.test(render));
t('通所の無い施設（列が0）は凡例の「＝通所(デイ)利用日に○。」を出さない（2026-12-13）', /\(!dcDays\.length \? '' : \(dcDefault/.test(render));
{
  /* 通所の事業所があるか（csHasDaycare_・2026-12-13 代表者の決定）を実際に動かす */
  const hs = cutF(CS, 'csHasDaycare_');
  const run = (fac) => { const b = { window: fac === undefined ? {} : { SUFacility: fac } }; b.SUFacility = b.window.SUFacility; vm.createContext(b); vm.runInContext(hs + '; this.r = csHasDaycare_();', b); return b.r; };
  t('通所なし（has が false）→ 列を出さない', run({ has: k => k !== '通所' }) === false);
  t('通所あり・has の無い前の部品・部品が無い・has が例外 → 今の列のまま', run({ has: () => true }) === true && run({}) === true && run(undefined) === true && run({ has: () => { throw new Error('x'); } }) === true);
}


console.log('\n— 5. 既定の施設の判定（dcDefault）を実際に動かす —');
{
  const fnSrc = cutF(CS, 'renderResidentListTable');
  const dl = line(fnSrc, /const dcDefault = [^\n]*;/);
  for (const [c, want] of [[undefined, true], [['月', '火', '水', '木', '金', '土'], true], [['月', '月'], true], [['月', '火', '水', '木', '金', '日'], false], [['月', '火', '水', '木', '金', '土', '日'], false]]) {
    const b = csDays(c);
    vm.runInContext('this.dcDays = this.f(); ' + dl.replace('const dcDefault', 'this.dcDefault') + ' this.legend = this.dcDefault ? "月〜土" : "ほか";', b);
    t('施設情報の値 ' + JSON.stringify(c) + ' → 既定の凡例「月〜土」を' + (want ? '使う' : '使わない'), b.dcDefault === want, b.dcDefault);
  }
}
console.log('\n— 6. 施設情報が後から届いた時、開いている利用者一覧を描き直す —');
t('onReady の中で、開いている一覧（mk-resident-list.open）だけ renderResidentListTable を呼ぶ', /SUFacility\.onReady\(function \(\) \{[\s\S]{0,800}?classList\.contains\('open'\)\) renderResidentListTable\(\)/.test(CS));

console.log(`\n${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
