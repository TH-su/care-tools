/* 勤怠の「支援の時間」（kintai-visit-calc.js・kintai-self-visit.js・kintai-visits.js・統合 0193・2026-12-10）の純関数と画面のつなぎの試験
   実行: node check/unit/kintai_visit_test.js
   守りたいこと: 終わった・取り消していない行だけを数える・支援中は合計に入れない・日ごと・人ごとの合計・手で入れる前の確かめ・
   CSV の式の頭を無害にする・本人の画面は HTML の代入を使わない・端末に残さない・閉じる時に捨てる。人と時刻は架空 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const V = require(path.join(ROOT, 'kintai-visit-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

t('時刻の表示', V.hm(0) === '0:00' && V.hm(605) === '10:05' && V.hm(1440) === '24:00' && V.hm(null) === '—' && V.hm(1441) === '—');
t('長さの表示', V.dur(0) === '0分' && V.dur(45) === '45分' && V.dur(60) === '1時間' && V.dur(135) === '2時間15分' && V.dur(-1) === '—');
t('時刻の読み取り', V.parseHm('9:05') === 545 && V.parseHm('09:05') === 545 && V.parseHm('24:00') === 1440 && V.parseHm('24:01') === null && V.parseHm('10:60') === null && V.parseHm('') === null && V.parseHm(null) === null);
t('手で入れる前の確かめ',
  V.checkAdd('2027-04-10', 600, 660, '2027-04-11', 0) === null &&
  V.checkAdd('2027-04-12', 600, 660, '2027-04-11', 0) === 'baddate' &&
  V.checkAdd('x', 600, 660, '2027-04-11', 0) === 'baddate' &&
  V.checkAdd('2027-04-10', 660, 660, '2027-04-11', 0) === 'badvalue' &&
  V.checkAdd('2027-04-10', null, 660, '2027-04-11', 0) === 'badvalue' &&
  V.checkAdd('2027-04-11', 600, 700, '2027-04-11', 650) === 'future' &&
  V.checkAdd('2027-04-11', 600, 640, '2027-04-11', 650) === null);
const rows = [
  { id: 'a', work_date: '2027-04-10', start_min: 600, end_min: 660, src: 'tap' },
  { id: 'b', work_date: '2027-04-10', start_min: 540, end_min: 570, src: 'manual' },
  { id: 'c', work_date: '2027-04-11', start_min: 600, end_min: null, src: 'tap' },
  { id: 'd', work_date: '2027-04-11', start_min: 480, end_min: 500, src: 'tap', voided_at: '2027-04-11T01:00:00Z' },
  { id: 'e', work_date: 'x', start_min: 1, end_min: 2 }, null
];
const D = V.byDay(rows);
t('日ごと: 日の古い順・開始の順・取り消しと形の違う行は除く', D.length === 2 && D[0].date === '2027-04-10' && D[0].rows.map(r => r.id).join() === 'b,a' && D[0].total === 90 && D[0].count === 2, D);
t('日ごと: 支援中の行は合計に入れず印だけ', D[1].total === 0 && D[1].count === 0 && D[1].open === true && D[1].rows.length === 1, D[1]);
const M = V.monthTotal(rows);
t('月分の合計', M.total === 90 && M.count === 2 && M.days === 1 && M.open === 1, M);
const S = V.byStaff([
  { staff_id: 's2', name: '架空 二', work_date: '2027-04-10', start_min: 600, end_min: 720 },
  { staff_id: 's1', name: '架空 一', work_date: '2027-04-10', start_min: 600, end_min: 630 },
  { staff_id: 's1', name: '架空 一', work_date: '2027-04-12', start_min: 600, end_min: 615 },
  { staff_id: 's1', name: '架空 一', work_date: '2027-04-12', start_min: 700, end_min: 760, voided_at: 'z', voided_by: 'self' }
]);
t('人ごと: 名前の順・合計・件数・日数・取り消しは別に持つ', S.length === 2 && S[0].staff_id === 's1' && S[0].total === 45 && S[0].count === 2 && S[0].days === 2 && S[0].voided.length === 1 && S[1].total === 120, S);
const csv = V.toCsv([{ staff_id: 's1', name: '=架空', work_date: '2027-04-10', start_min: 600, end_min: 660, src: 'tap' }, { staff_id: 's1', name: 'a,b', work_date: '2027-04-09', start_min: 60, end_min: null, src: 'manual', voided_at: 'z' }]);
const L = csv.replace(/^﻿/, '').split('\r\n');
t('CSV: BOM・見出し・日の順・式の頭を無害に・区切りを囲む・支援中と取り消し', csv.charCodeAt(0) === 0xFEFF && L[0] === '職員ID,氏名,日付,開始,終了,時間（分）,入れ方,取り消し' &&
  L[1] === 's1,"a,b",2027-04-09,1:00,支援中,,手で入力,取り消し' && L[2] === "s1,'=架空,2027-04-10,10:00,11:00,60,押して記録,", L);
t('断りの文は職員に分かる言葉', V.errText('overlap').indexOf('重なって') >= 0 && V.errText('zzz') === V.errText('server') && V.errText('noperm').indexOf('許可') >= 0);

/* 画面のつなぎ */
const sv = read('kintai-self-visit.js'), sj = read('kintai-self.js'), sh = read('kintai-self.html'), kv = read('kintai-visits.js'), kj = read('kintai.js'), kh = read('kintai.html');
t('本人の画面: HTML の代入・console・端末への保存を使わない', !/innerHTML|insertAdjacentHTML|outerHTML/.test(sv) && !/console\./.test(sv) && !/localStorage|sessionStorage/.test(sv));
t('本人の画面: 4つの書く op を送る', /send\('visit_start'/.test(sv) && /send\('visit_end'/.test(sv) && /send\('visit_add'/.test(sv) && /send\('visit_void'/.test(sv));
t('本人の画面: メニューのボタンは初めは隠し、許可（on）の時だけ出す', /id="t-visit"[^>]*hidden/.test(sh) && /r\.on === true/.test(sv));
t('本人の画面: 閉じる時に捨てる・開いた時に始める・タブに visit', /KintaiSelfVisit\.reset\(\)/.test(sj) && /KintaiSelfVisit\.start\(/.test(sj) && /'slip'(, 'ext')?, 'visit'(, 'pass')?(, 'mypin')?\]/.test(sj));
t('本人の画面: 部品を読み込む（計算 → 画面の順）', sh.indexOf('kintai-visit-calc.js?v=') > 0 && sh.indexOf('kintai-visit-calc.js?v=') < sh.indexOf('kintai-self-visit.js?v='));
t('事務所の画面: 部品がある時だけタブ・vs- の操作をつなぐ・印刷しない', /var VS = window\.KintaiVisits \|\| null;/.test(kj) && /if \(VS\) TABS\.push\('visit'\)/.test(kj) && /a\.indexOf\('vs-'\) === 0/.test(kj) && /no-print vs-office/.test(kv));
t('事務所の画面: 外の値は esc を通す・端末に残さない', !/localStorage|sessionStorage/.test(kv) && !/console\./.test(kv) && /esc\(p\.name\)/.test(kv) && /esc\(r\.void_reason\)/.test(kv));
t('事務所の画面: 部品を読み込む（kintai.js より前）', kh.indexOf('kintai-visit-calc.js?v=') > 0 && kh.indexOf('kintai-visits.js?v=') > kh.indexOf('kintai-visit-calc.js?v=') && kh.indexOf('kintai-visits.js?v=') < kh.indexOf('<script src="kintai.js?v='));

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
