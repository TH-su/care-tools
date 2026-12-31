/* 派遣の枠の画面の部品（haken-slot.js・haken-job.js・su-haken-badge.js）の守りの試験（2026-12-31 本人指示）
   実行: node check/unit/haken_page_test.js
   守りたいこと: 管理者だけ・現場の端末では聞かない・端末に残さない・外へ送らない・氏名を持たない・札の文が純関数と同じ・画面の入口と版 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const code = (f) => rd(f).replace(/\/\*[\s\S]*?\*\//g, '');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const K = require(path.join(ROOT, 'haken-calc.js'));
const SLOT = code('haken-slot.js'), JOB = code('haken-job.js'), CALC = code('haken-calc.js'), BADGE = code('su-haken-badge.js');
const IDX = rd('index.html'), ATS = rd('ats.html'), AN = rd('shift-analyzer.html');

console.log('\n— 1. 残さない・送らない —');
[['haken-slot.js', SLOT], ['haken-job.js', JOB], ['haken-calc.js', CALC], ['su-haken-badge.js', BADGE]].forEach(([f, s]) => {
  t(f + '：端末に書かない・自分で通信しない・console に出さない・外の AI を呼ばない', !/setItem|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest|sendBeacon|console\.|su-ai|anthropic/i.test(s));
});
t('呼ぶ口は3つだけ', JSON.stringify([...new Set((SLOT + JOB + BADGE).match(/haken_[a-z_]+/g))].sort()) === JSON.stringify(['haken_settings_put', 'haken_slots_badge', 'haken_slots_get']));
t('採用管理へ渡すのは案の記号と期間だけ', (SLOT.match(/ats\.html\?[^#]*#job/g) || []).length === 1 && /ats\.html\?haken=' \+ esc\(p\.id\) \+ '&amp;ym=' \+ esc\(b\.id\) \+ '#job/.test(SLOT));
t('費用・時給・率の額をコードに書かない', !/(rate|wage|lo|hi|job|burden|min)['\"]?\s*[:=]\s*\d{2,}/.test(SLOT + JOB + CALC));

console.log('\n— 2. 札 —');
let opt = null; const win = { SUTileBadge: { make: (o) => { opt = o; return { start() {}, apply() {} }; } } };
vm.runInNewContext(rd('su-haken-badge.js'), { window: win });
t('管理者だけ・数だけの口・過去シフト分析のタイル・.due でない', opt.href === 'shift-analyzer.html' && opt.cls === 'hakendue' && JSON.stringify(opt.roles) === '["admin"]' && opt.rpc === 'haken_slots_badge' && !opt.due && !opt.field);
const cs = [{ ok: true, show: true, ym: '2027-01', count: 18, prev: 17 }, { ok: true, show: true, ym: '2026-12', count: 3, prev: 0 }, { ok: true, show: true, ym: '2026-12', count: 3, prev: 3 }, { ok: true, show: false, ym: '2026-12', count: 3, prev: 1 }, { ok: false }, null, { ok: true, show: true, ym: '<b>', count: 3, prev: 1 }, { ok: true, show: true, ym: '2026-12', count: '3', prev: 1 }, { ok: true, show: true, ym: '2026-12', count: 2.5, prev: 1 }];
t('札の文は haken-calc.js と同じ', cs.every((c) => win.SUHakenBadge.text(c) === K.badgeText(c)) && win.SUHakenBadge.text(cs[0]) !== '');
t('共通の作りが無ければ何もしない', (() => { const w = {}; vm.runInNewContext(rd('su-haken-badge.js'), { window: w }); return !w.SUHakenBadge; })());
const ver = (s, f) => (s.match(new RegExp(f.replace(/\./g, '\\.') + '\\?v=([0-9.-]+)', 'g')) || []);
t('メニューは先読みと同じ版で、共通の作りの後に読み、開始と付け直しを呼ぶ', ver(IDX, 'su-haken-badge.js').length === 2 && new Set(ver(IDX, 'su-haken-badge.js')).size === 1 && IDX.indexOf('<script src="su-tile-badge.js') < IDX.indexOf('<script src="su-haken-badge.js') && /SUHakenBadge\.apply\(main\)/.test(IDX) && /SUHakenBadge\.start\(main\)/.test(IDX) && (IDX.match(/\.tile \.hakendue \{/g) || []).length === 3);

console.log('\n— 3. 画面の入口 —');
t('シフト分析は入れ物（印刷に出さない・初めは隠す）と読み込みだけ', /<section class="card noprint" id="hakenSlots"[^>]* hidden><\/section>/.test(AN) && ver(AN, 'haken-slot.js').length === 2 && !/HakenCalc|haken_slots_get/.test(AN));
t('採用管理のタブは一覧・ボタン・入れ物の3か所にあり、開いた時だけ部品を読む', /var TABS=\[[^\]]*'job'/.test(ATS) && /id="t-job" data-tab="job" aria-controls="p-job"/.test(ATS) && /id="p-job" role="tabpanel" aria-labelledby="t-job" hidden/.test(ATS) && !/<script src="haken-/.test(ATS));
t('閉じる時に下書きを捨て、直した下書きがある時はページを離れる前に確かめる', /SUHakenJob\.drop\(\)/.test(ATS) && /SUHakenJob\.dirty\(\)/.test(ATS));
const vs = [].concat(ver(SLOT, 'haken-calc.js'), ver(ATS, 'haken-calc.js')), vc = [].concat(ver(SLOT, 'haken-slot.css'), ver(ATS, 'haken-slot.css'));
t('同じ部品の版は画面によらず1種類', vs.length === 2 && new Set(vs).size === 1 && vc.length === 2 && new Set(vc).size === 1, [vs, vc]);
t('共通の CSS は hks の中だけに効き、印刷に出さない', (() => { const c = rd('haken-slot.css').replace(/\/\*[\s\S]*?\*\//g, ''); return (c.match(/[^{}]+(?=\{)/g) || []).filter((x) => !/@media/.test(x)).every((x) => /^\s*\.hks\b/.test(x)) && /@media print \{ \.hks \{ display: none/.test(c); })());
t('公開の許可に全部ある', ['haken-calc.js', 'haken-slot.js', 'haken-slot.css', 'haken-job.js', 'su-haken-badge.js', 'check/haken_e2e.mjs'].every((f) => rd('.gitignore').split('\n').indexOf('!/' + f) >= 0));
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
