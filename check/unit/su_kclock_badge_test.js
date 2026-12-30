/* メニューの「勤怠管理」のタイルの、打刻のタブレットを置いた後の最初の3日の札（su-kclock-badge.js）の試験（2026-12-30 新設・本人指示）
   実行: node check/unit/su_kclock_badge_test.js
   守りたいこと: 管理者だけ・数だけの口・.due でない／札の文は「打刻 押した人数／予定の人数 人」だけ（名前・番号を出さない）／
                3日を過ぎた・形が違う・読めない時は出さない／メニューは先読みと同じ版で読み、付け直しと開始を呼ぶ／公開の許可にある */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const BADGE = read('su-kclock-badge.js'), IDX = read('index.html');
let opt = null;
const win = { SUTileBadge: { make: (o) => { opt = o; return { start() {}, apply() {} }; } } };
vm.runInNewContext(BADGE, { window: win });
const T = win.SUKclockBadge.text;

console.log('\n— 1. 役割と口 —');
t('札は管理者だけ・数だけの口・勤怠管理のタイル・.due でない名前', !!opt && opt.href === 'kintai.html' && opt.cls === 'kclockdue' && JSON.stringify(opt.roles) === '["admin"]' && opt.rpc === 'kintai_clock_start_badge' && !opt.due && !opt.fieldOk && !opt.read);
t('共通の作りが無ければ何もしない', (() => { const w = {}; vm.runInNewContext(BADGE, { window: w }); return !w.SUKclockBadge; })());
t('部品は端末に何も残さない・通信を自分で持たない', !/localStorage|sessionStorage|fetch\(|XMLHttpRequest|innerHTML/.test(BADGE.replace(/\/\*[\s\S]*?\*\//g, '')));

console.log('\n— 2. 札の文 —');
t('1〜3日目: 「打刻 押した人数／予定の人数 人」', T({ ok: true, show: true, day: 1, punched: 5, planned: 12 }) === '打刻 5／12人' && T({ ok: true, show: true, day: 3, punched: 0, planned: 8 }) === '打刻 0／8人');
t('予定が0人で押した人がいる日は人数だけ・どちらも0なら出さない', T({ ok: true, show: true, day: 2, punched: 4, planned: 0 }) === '打刻 4人' && T({ ok: true, show: true, day: 2, punched: 0, planned: 0 }) === '');
const bad = [null, undefined, {}, 'x', { ok: false, show: true, day: 1, punched: 1, planned: 2 }, { ok: true, show: false }, { ok: true, show: false, day: 1, punched: 1, planned: 2 },
  { ok: true, show: true, day: 4, punched: 1, planned: 2 }, { ok: true, show: true, day: 0, punched: 1, planned: 2 }, { ok: true, show: true, day: '1', punched: 1, planned: 2 },
  { ok: true, show: true, day: 1, punched: -1, planned: 2 }, { ok: true, show: true, day: 1, punched: 1.5, planned: 2 }, { ok: true, show: true, day: 1, punched: '3', planned: 2 },
  { ok: true, show: true, day: 1, punched: 1, planned: 100001 }, { ok: true, show: true, day: 1, punched: 1 }, { ok: true, show: 'true', day: 1, punched: 1, planned: 2 }];
t('3日を過ぎた・出さない印・形が違う・数でない時は出さない', bad.every((d) => T(d) === ''), bad.map((d) => T(d)));
t('答えにほかの物（名前など）が混ざっても、札に出るのは数だけ', T({ ok: true, show: true, day: 1, punched: 2, planned: 3, name: '架空 一郎', staff: ['x'] }) === '打刻 2／3人');

console.log('\n— 3. メニューと公開 —');
const ver = (s, f) => (s.match(new RegExp(f.replace('.', '\\.') + '\\?v=([0-9.-]+)', 'g')) || []);
t('メニューは札の部品を、先読みと同じ版で読み、付け直しと開始を呼ぶ', ver(IDX, 'su-kclock-badge.js').length === 2 && new Set(ver(IDX, 'su-kclock-badge.js')).size === 1 && /SUKclockBadge\.apply\(main\)/.test(IDX) && /SUKclockBadge\.start\(main\)/.test(IDX));
t('共通の作り（su-tile-badge.js）より後に読む', IDX.indexOf('<script src="su-tile-badge.js') >= 0 && IDX.indexOf('<script src="su-tile-badge.js') < IDX.indexOf('<script src="su-kclock-badge.js'));
t('メニューの札の見た目は .tile .kclockdue（3か所）', (IDX.match(/\.tile \.kclockdue \{/g) || []).length === 3);
t('公開の許可に部品がある', read('.gitignore').split('\n').indexOf('!/su-kclock-badge.js') >= 0);

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
