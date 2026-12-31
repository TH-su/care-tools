/* 勤怠の「予定と打刻（外の支援）」（kintai-ext-calc.js・kintai-self-ext.js・kintai-ext.js・統合 0289・2026-12-31 本人指示）の純関数と画面のつなぎの試験
   実行: node check/unit/kintai_ext_calc_test.js
   守りたいこと: 終わった予定だけが押せる・枠の置き方（重なりは横に並べる）・動かしても長さを保ち5分きざみ・区分と内容の1行・
   本人の画面は HTML の代入を使わない・端末に残さない・打刻の時刻を送らない・閉じる時に捨てる。人と時刻は架空 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'kintai-ext-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const P = (o) => Object.assign({ id: null, res: 'r1', ev: 'e1', pd: '2027-04-05', d: '2027-04-05', s: 600, e: 660, cat: '生活３', detail: '調理・買い物', st: 'plan', mv: false, ps: 600, pe: 660, pcat: '生活３', pdt: '調理・買い物', why: null, rev: 0, lk: false }, o || {});

console.log('— 1. 時刻と日付 —');
t('時刻の表示と読み取り', C.hm(0) === '0:00' && C.hm(605) === '10:05' && C.hm(1440) === '24:00' && C.hm(1441) === '—' && C.hm2(545) === '09:05' && C.parseHm('09:05') === 545 && C.parseHm('24:01') === null && C.parseHm('9:60') === null && C.parseHm('') === null);
t('長さ・範囲', C.dur(30) === '30分' && C.dur(60) === '1時間' && C.dur(75) === '1時間15分' && C.range(600, 660) === '10:00〜11:00');
t('日付の足し算は月と年をまたぐ', C.addDays('2027-12-31', 1) === '2028-01-01' && C.addDays('2028-03-01', -1) === '2028-02-29' && C.diffDays('2027-04-10', '2027-04-05') === 5 && C.addDays('x', 1) === null);
t('ありえない日は断る', C.okDate('2027-02-30') === false && C.okDate('2027-02-28') === true && C.okDate(20270228) === false);
t('曜日つきの表示', C.dayLabel('2027-04-05') === '4/5（月）' && C.days('2027-04-05', 3).join() === '2027-04-05,2027-04-06,2027-04-07');

console.log('— 2. 内容と状態 —');
t('区分と支援の内容を1行に（例: 生活３　調理・買い物）', C.what(P()) === '生活３　調理・買い物' && C.what({ cat: '身体１' }) === '身体１' && C.what({ detail: '見守り' }) === '見守り' && C.what({}) === '（内容の記入なし）');
t('状態の言い方', C.stateText(P()) === '予定' && C.stateText(P({ mv: true })) === '変更あり' && C.stateText(P({ st: 'done', mv: true })) === '打刻済み' && C.stateText(P({ st: 'skip' })) === '中止');
t('元の予定の1行は、変えた時だけ', C.planText(P()) === '' && C.planText(P({ mv: true, d: '2027-04-06', s: 630, e: 690 })) === '元の予定: 4/5（月） 10:00〜11:00　生活３　調理・買い物' && C.planText(P({ mv: true, ev: null })) === '');
t('形の違う行は捨てる', C.clean([P(), P({ e: 600 }), P({ d: '4/5' }), P({ st: 'x' }), P({ id: null, ev: null }), null, P({ id: 'a', ev: null, pd: null })]).length === 2);
t('予定を指す鍵と送る形', C.keyOf(P()) === 'p:r1|e1|2027-04-05' && C.keyOf(P({ id: 'u1' })) === 'i:u1' && JSON.stringify(C.refOf(P())) === '{"res":"r1","ev":"e1","pd":"2027-04-05"}' && JSON.stringify(C.refOf(P({ id: 'u1' }))) === '{"id":"u1"}');

console.log('— 3. 押して打刻できるか —');
t('終わった予定だけが押せる', C.canDone(P(), '2027-04-05', 660) === null && C.canDone(P(), '2027-04-05', 659) === 'notyet' && C.canDone(P(), '2027-04-04', 900) === 'future');
t('予定の打刻は当日だけ（前の日は、きのうでも押せない）', C.canDone(P(), '2027-04-06', 0) === 'pastday' && C.canDone(P(), '2027-05-07', 0) === 'pastday' && /当日だけ/.test(C.errText('pastday')));
t('打刻済み・中止・締め済みは押せない', C.canDone(P({ st: 'done' }), '2027-04-06', 0) === 'done' && C.canDone(P({ st: 'skip' }), '2027-04-06', 0) === 'skipped' && C.canDone(P({ lk: true }), '2027-04-06', 0) === 'locked');
const list = [P({ ev: 'b', s: 660, e: 720 }), P({ ev: 'a' }), P({ ev: 'c', s: 840, e: 900 }), P({ ev: 'y', pd: '2027-04-04', d: '2027-04-04' }), P({ ev: 'z', st: 'done' })];
t('打刻できる予定は今日の終わった予定だけ・時刻の順', C.ready(list, '2027-04-05', 720).map((x) => x.ev).join() === 'a,b');
t('今日の予定の一覧は、今日の全部を始まりの順に（前の日は入れない）', C.todayList(list, '2027-04-05').map((x) => x.ev).join() === 'a,z,b,c');
t('一覧の右の語: 押せる時は無し・まだの時は終わりの時刻・打刻済み・中止', C.waitText(P(), '2027-04-05', 720) === null && C.waitText(P({ s: 840, e: 900 }), '2027-04-05', 720) === '15:00 から' && C.waitText(P({ st: 'done' }), '2027-04-05', 720) === '打刻済み' && C.waitText(P({ st: 'skip' }), '2027-04-05', 720) === '中止' && C.waitText(P({ lk: true }), '2027-04-05', 720) === '締め済み');

console.log('— 4. 盤面 —');
const lay = C.layout([P({ ev: 'a', s: 600, e: 660 }), P({ ev: 'b', s: 630, e: 690 }), P({ ev: 'c', s: 660, e: 720 }), P({ ev: 'd', s: 900, e: 910 }), P({ ev: 'x', d: '2027-04-06' })], '2027-04-05');
t('重なる枠は横に並べ、続けての枠は同じ列に戻す', lay.length === 4 && lay.map((i) => i.slot.ev + i.col + '/' + i.cols).join() === 'a0/2,b1/2,c0/2,d0/1', lay.map((i) => i.slot.ev + i.col + '/' + i.cols));
t('短い枠は、見た目の最小の長さ（30分）で置く', lay[3].len === 30 && lay[0].len === 60);
t('盤面の時間の幅は 7〜20時を既定に、はみ出す分だけ広げる', JSON.stringify(C.hours([], ['2027-04-05'])) === '{"from":7,"to":20}' && JSON.stringify(C.hours([P({ s: 330, e: 400 }), P({ ev: 'n', s: 1260, e: 1300 })], ['2027-04-05'])) === '{"from":5,"to":22}');
t('動かしても長さは同じ・5分きざみ・1日の中に収める', JSON.stringify(C.moved(P(), 643)) === '{"s":645,"e":705}' && JSON.stringify(C.moved(P(), -50)) === '{"s":0,"e":60}' && JSON.stringify(C.moved(P(), 1500)) === '{"s":1380,"e":1440}');
t('長さを変える時は、始まりより5分以上後', JSON.stringify(C.resized(P(), 712)) === '{"s":600,"e":710}' && JSON.stringify(C.resized(P(), 500)) === '{"s":600,"e":605}');
t('変える前の確かめ', C.checkEdit('2027-04-05', 600, 660, '2027-04-05') === null && C.checkEdit('2027-04-05', 660, 660, '2027-04-05') === 'badvalue' && C.checkEdit('2027-06-07', 600, 660, '2027-04-05') === 'baddate' && C.checkEdit('2027-06-06', 600, 660, '2027-04-05') === null && C.checkEdit('2027-03-04', 600, 660, '2027-04-05') === 'baddate' && C.checkEdit('x', 600, 660, null) === 'baddate');
t('重なりの知らせ（自分自身と中止は数えない・続けては重なりにしない）', C.overlaps([P()], '2027-04-05', 630, 700, null) === true && C.overlaps([P()], '2027-04-05', 630, 700, 'p:r1|e1|2027-04-05') === false && C.overlaps([P({ st: 'skip' })], '2027-04-05', 630, 700, null) === false && C.overlaps([P()], '2027-04-05', 660, 700, null) === false);

console.log('— 5. 文 —');
const codes = ['noperm', 'notfound', 'future', 'notyet', 'old', 'pastday', 'locked', 'overlap', 'done', 'notdone', 'skipped', 'conflict', 'baddate', 'badvalue', 'toomany', 'clientid', 'net', 'server'];
t('データベースの断りの語は全部、職員に分かる文になる（英字の語を出さない）', codes.every((c) => C.errText(c) && !/[a-z_]{4,}/.test(C.errText(c))) && !/[a-z_]{4,}/.test(C.errText('zzzz')));
t('打刻できた時の文', C.doneText(P(), false) === '4/5（月） 出勤 10:00・退勤 11:00 で記録しました。' && C.doneText(P(), true) === 'もう記録されています（4/5（月） 出勤 10:00・退勤 11:00）。');
t('事務所の一覧の言い方', /^変更: 4\/5（月） 10:00〜11:00　生活３　調理・買い物 → 4\/6（火） 10:30〜11:30/.test(C.changeText(P({ mv: true, d: '2027-04-06', s: 630, e: 690 }))) && /^中止: 4\/5（月） 10:00〜11:00/.test(C.changeText(P({ st: 'skip', mv: true }))) && /^予定に無い支援を足した: /.test(C.changeText(P({ id: 'u', ev: null, pd: null, mv: true }))));

console.log('— 6. 画面のつなぎ —');
const se = read('kintai-self-ext.js'), sj = read('kintai-self.js'), sh = read('kintai-self.html'), ke = read('kintai-ext.js'), kj = read('kintai.js'), kh = read('kintai.html'), tc = read('kintai-timecard.js');
const code = se.replace(/\/\*[\s\S]*?\*\//g, '');
t('本人の画面: HTML の代入・style の属性・console を使わない', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|setAttribute\('style'|cssText|console\./.test(code));
t('本人の画面: 端末に残さない（localStorage・sessionStorage・indexedDB・cookie に触れない）', !/localStorage|sessionStorage|indexedDB|document\.cookie/.test(code));
t('本人の画面: 打刻で送るのは予定を指す物だけ（時刻・職員を足さない）', /ask2\('ext_done', C\.refOf\(x\), my\)/.test(code) && !/staff_id|Date\.now\(\)[^;]*ext_done/.test(code));
t('本人の画面: 動かした後は確かめの窓を通す（離した時にすぐ送らない）', /function onUp[\s\S]*?openEdit\(d\.slot, \{ d: d\.d, s: d\.s, e: d\.e \}/.test(code) && !/function onUp[\s\S]*?send\(/.test(code.slice(code.indexOf('function onUp'), code.indexOf('function onCancel'))));
t('本人の画面: 部品を読み込む（計算 → 画面の順）・メニューのボタンは初め隠す', sh.indexOf('kintai-ext-calc.js?v=') > 0 && sh.indexOf('kintai-ext-calc.js?v=') < sh.lastIndexOf('kintai-self-ext.js?v=') && /id="t-ext" data-tab="ext"[^>]* hidden>予定と打刻（外の支援）</.test(sh) && /id="p-ext" hidden/.test(sh));
t('本人の画面: 閉じる時に捨てる・開いた時に始める', /KintaiSelfExt\.reset\(\)/.test(sj) && /KintaiSelfExt\.start\(/.test(sj) && /TABS = \[[^\]]*'ext'/.test(sj));
t('事務所の画面: 部品を読み込む（kintai.js より前）', kh.indexOf('kintai-ext-calc.js?v=') > 0 && kh.indexOf('kintai-ext.js?v=') < kh.lastIndexOf('kintai.js?v=') && kh.indexOf('kintai-ext-calc.js?v=') < kh.lastIndexOf('kintai-ext.js?v='));
t('事務所の画面: 印刷しない・画面に入れる値は esc を通す', /class="no-print ex-office"/.test(ke) && !/\+ r\.(name|staff|why|id) \+/.test(ke) && !/\+ s\.name \+/.test(ke));
t('事務所の画面: 予定からの打刻の出どころを言う', /source === 'plan' \? '（予定から）'/.test(kj) && /source === 'plan' \? '本人のスマホ（外の支援の予定から）'/.test(kj) && /q\.source === 'plan' \? \['予'/.test(tc));
t('事務所の画面: 氏名を端末に残さない', !/localStorage|sessionStorage/.test(ke.replace(/\/\*[\s\S]*?\*\//g, '')));

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
