/* 勤怠管理の「個人の月」のタイムカードの並び（kintai-timecard.js・2026-11-30 本人指示）の試験
   実行: node check/unit/kintai_timecard_test.js
   守りたいこと:
     1. 数え方は持たない: 日の行は塊の値を足すだけ（予定内＝実働−予定を超えた時間）・週の小計と表の合計は日の行の和
     2. 週の区切りは設定の週の始まりの曜日（0＝日曜〜6＝土曜）
     3. 生の打刻を必ず出す（出勤・退勤の欄に打刻の時刻・控えと事務所の印）・数えた時刻は別の欄
     4. 期間の全部の日を出す（打刻の無い日も）・選びを切ると打刻の無い日を出さない
     5. 画面に入れる値はエスケープを通す・中身は no-print（紙は今までの personHtml のまま）
     6. 端末に何も残さない（localStorage・sessionStorage を使わない）・kintai.js は部品が無い時に今までの画面を出す
   ★職員は架空（試験 甲）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'kintai-timecard.js'), 'utf8');
const K = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8');
const H = fs.readFileSync(path.join(ROOT, 'kintai.html'), 'utf8');
const G = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }

const listeners = [];
const win = { document: { addEventListener: (k, f) => listeners.push(k) } };
win.window = win;
vm.runInNewContext(SRC, win);
const TC = win.KintaiTimecard;

console.log('\n— 1. 数え方は持たない —');
const r = TC.dayRow({ blocks: [{ workMin: 540, overtimeMin: 60, nightMin: 0, holidayMin: 0, lateMin: 0, earlyLeaveMin: 0, breakMin: 60 }, { workMin: 120, overtimeMin: 0, nightMin: 30, holidayMin: 120, lateMin: 5, earlyLeaveMin: 7, breakMin: 0 }] });
t('日の行: 予定内＝実働−予定超え・ほかは塊の和', r.inMin === 600 && r.otMin === 60 && r.workMin === 660 && r.nightMin === 30 && r.holMin === 120 && r.lateMin === 5 && r.earlyMin === 7 && r.breakMin === 60, r);
t('塊の無い日・壊れた入力でも 0（例外を出さない）', TC.dayRow(null).workMin === 0 && TC.dayRow({ blocks: [null] }).workMin === 0);
t('予定超えが実働より大きくても予定内は負にしない', TC.dayRow({ blocks: [{ workMin: 30, overtimeMin: 60 }] }).inMin === 0);

console.log('\n— 2. 週の区切り —');
t('日曜始まり: 2025-12-06（土）は 11/30 の週', TC.weekKey('2025-12-06', 0) === '2025-11-30');
t('日曜始まり: 2025-12-07（日）は 12/07 の週', TC.weekKey('2025-12-07', 0) === '2025-12-07');
t('月曜始まり: 2025-12-07（日）は 12/01 の週', TC.weekKey('2025-12-07', 1) === '2025-12-01');
t('土曜始まり: 2025-12-05（金）は 11/29 の週', TC.weekKey('2025-12-05', 6) === '2025-11-29');

console.log('\n— 3〜5. 描いた中身 —');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fm = (m) => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
const hm = (v) => { const d = new Date(Date.parse(v) + 9 * 3600000); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
const blk = (date, ins, outs, src) => ({ staff_id: 's1', work_date: date, sched: true, schedStart: 0, schedEnd: 0, symbol: '日', flags: [], checked: false,
  punches: [{ kind: 'in', at: date + 'T' + ins + ':00+09:00', source: src || 'tablet' }, { kind: 'out', at: date + 'T' + outs + ':00+09:00', source: 'office' }],
  countStart: 1, countEnd: 2, breakMin: 60, workMin: 480, overtimeMin: 0, nightMin: 0, holidayMin: 0, lateMin: 0, earlyLeaveMin: 0 });
const p = { staff: { staff_id: 's1', office: 'facility' }, days: [
  { date: '2025-12-01', blocks: [blk('2025-12-01', '08:55', '18:02', 'offline')], paidMin: 0, holidayMin: 0, note: { note: '<img src=x onerror=1>' } },
  { date: '2025-12-02', blocks: [blk('2025-12-02', '09:00', '18:00')], paidMin: 0, holidayMin: 0 },
  { date: '2025-12-08', blocks: [blk('2025-12-08', '09:00', '18:00')], paidMin: 0, holidayMin: 0 }],
  sum: { workMin: 1440, schedInMin: 1440, legalInOverMin: 0, legalOverMin: 0, holidayMin: 0, overtimeMin: 0, nightMin: 0, lateMin: 0, earlyLeaveMin: 0, lateCount: 0, earlyLeaveCount: 0,
    workDays: 3, paidDays: 0, paidMin: 0, absentDays: 0, noPunchDays: 0, reviewCount: 0, uncountedMin: 0, holidayWorkDays: 0, nightShiftCount: 0 } };
const dates = []; for (let d = 1; d <= 10; d++) dates.push('2025-12-' + String(d).padStart(2, '0'));
const ctx = (over) => Object.assign({ p, esc, fm, hm, sel: '<select id="g-staff"></select>', acts: '<button data-act="print">印刷</button>', warns: [], offices: '見本 24:00', officeLabel: '見本<b>',
  period: () => ({ from: '2025-12-01', to: '2025-12-10' }), dates: () => dates, perLabel: '2025年12月分', locked: () => false, legalHoliday: 0, weekStart: 0, ids: ['s1'],
  schedText: () => '日 09:00〜18:00', countText: () => '09:00〜18:00', flagTags: () => '', absTags: () => '', exTags: () => '', exBtn: () => '' }, over || {});
const out = TC.html(ctx());
t('中身は no-print の箱の中だけ', /^<div class="ktc no-print">/.test(out));
t('生の打刻を出す（08:55・18:02）・控えと事務所の印', /08:55/.test(out) && /18:02/.test(out) && />控</.test(out) && />事</.test(out));
t('数えた時刻は別の欄', /09:00〜18:00<\/td>/.test(out) && /<th>数えた時刻<\/th>/.test(out));
t('期間の全部の日（10日）を出す', (out.match(/class="ktc-pen"/g) || []).length === 10);
t('週の小計は2つ（見出しは期間の中の最初の日 12/01 と 12/07）・小計は日の行の和（16:00 と 8:00）', (out.match(/class="ktc-wk"/g) || []).length === 2 && /12\/01 からの週[\s\S]*?ktc-tot">16:00/.test(out) && /12\/07 からの週[\s\S]*?ktc-tot">8:00/.test(out));
const pw = JSON.parse(JSON.stringify(p)); pw.sum.weeks = { '2025-11-30': { inMin: 2700, overMin: 300, capMin: 2400, leadMin: 0 }, '2025-12-07': { inMin: 480, overMin: 0, capMin: 2880, leadMin: 0 } }; pw.sum.legalFrameMin = 10285;
const outw = TC.html(ctx({ p: pw, variableMonth: true }));
t('週の適用前・適用後: 超えた週は「法定内 45:00 → 法定内 40:00・法定外 5:00」', /適用前: 法定内 45:00　→　適用後: 法定内 40:00・法定外 5:00（週の上限 40:00 を超えた分）/.test(outw));
t('週の適用前・適用後: 超えない週は「同じ」と週の上限（予定48時間の週は 48:00）', /適用前: 法定内 8:00　→　適用後: 同じ（週の上限 48:00 を超えていない）/.test(outw));
const pl = JSON.parse(JSON.stringify(pw)); pl.sum.weeks['2025-11-30'] = { inMin: 1440, overMin: 960, capMin: 2400, leadMin: 1920 };
t('前の月分の日を合わせる週は「前の月分の日の 32:00 を合わせて 56:00」と出す', /適用前: 法定内 24:00（前の月分の日の 32:00 を合わせて 56:00）　→　適用後: 法定内 8:00・法定外 16:00/.test(TC.html(ctx({ p: pl }))));
t('週の値が無い月分（取り込みの月など）は行を出さない', !/ktc-wk2/.test(out));
t('労働基準時間（171:25）を時間集計の先頭に出す・変形の時の説明', /労働基準時間<\/th>/.test(outw) && /rowspan="2">171:25</.test(outw) && /1か月単位の変形労働時間制/.test(outw));
t('総枠が無い時は「—」', /労働基準時間[^]*?rowspan="2"><span class="ktc-na">—/.test(out));
t('表の合計は日の行の和（24:00）', /表の合計[\s\S]*?ktc-tot">24:00/.test(out));
const pq = JSON.parse(JSON.stringify(p)); pq.days[1].blocks[0].punches = [{ kind: 'out', at: '2025-12-02T12:00:00+09:00', source: 'tablet' }, { kind: 'in', at: '2025-12-02T13:00:00+09:00', source: 'tablet' }, { kind: 'out', at: '2025-12-02T18:00:00+09:00', source: 'tablet' }];
const outq = TC.html(ctx({ p: pq }));
t('出・退の順がそろわない日は時刻の順に1つの欄（退 12:00 → 出 13:00 → 退 18:00）', /ktc-mix" colspan="2">退 [^]*?12:00[^]*?出 [^]*?13:00[^]*?退 [^]*?18:00/.test(outq));
{
  const one = (kind) => { const x = JSON.parse(JSON.stringify(p)); x.days[1].blocks[0].punches = [{ kind, at: '2025-12-02T18:03:00+09:00', source: 'tablet' }]; return TC.html(ctx({ p: x })); };
  t('退勤だけの日は「退勤」の欄に入る（出勤の欄は空・2026-12-28 本人指示）', /<td class="ktc-p"><\/td><td class="ktc-p"><span class="ktc-pm"[^>]*>打<\/span>18:03<\/td>/.test(one('out')) && !/ktc-mix/.test(one('out')));
  t('出勤だけの日は「出勤」の欄に入る（退勤の欄は空）', /<td class="ktc-p"><span class="ktc-pm"[^>]*>打<\/span>18:03<\/td><td class="ktc-p"><\/td>/.test(one('in')));
  const off = TC.html(ctx({ freeText: () => '', offText: (d) => (d === '2025-12-03' || d === '2025-12-02' ? '公休' : '') }));
  t('予定も打刻も無い日は休みの文字（公休）を予定の欄に出す・予定のある日には出さない', (off.match(/<td>公休<\/td>/g) || []).length === 1);
}
t('一部だけ法定休日の日は「平日（一部が法定休日）」', (() => { const ph = JSON.parse(JSON.stringify(p)); ph.days[0].holidayMin = 60; ph.days[0].workMin = 480; return /平日（一部が法定休日）/.test(TC.html(ctx({ p: ph }))); })());
t('メモ・事業所名はエスケープする', out.indexOf('<img src=x') < 0 && out.indexOf('&lt;img src=x onerror=1&gt;') >= 0 && out.indexOf('見本<b>') < 0);
t('日曜は ktc-sun・土曜は ktc-sat（曜日の字も出す）', /ktc-d ktc-sun">12\/07（日）/.test(out) && /ktc-d ktc-sat">12\/06（土）/.test(out));
t('法定休日を決めていない時は「決めていない」と出す', /決めていない/.test(TC.html(ctx({ legalHoliday: null }))));
t('締めてある月分は日に「締」', /title="締めてある月分">締/.test(TC.html(ctx({ locked: () => true }))));
t('前の人・次の人: 1人だけの時は両方押せない', /data-ktc="prev" disabled/.test(out) && /data-ktc="next" disabled/.test(out));

console.log('\n— 4. 打刻の無い日を出さない選び —');
const ev = { change: null };
const win2 = { document: { addEventListener: (k, f) => { ev[k] = f; }, getElementById: () => null } };
win2.window = win2;
vm.runInNewContext(SRC, win2);
let rp = 0; win2.KintaiTimecard.bind(() => { rp++; });
ev.change({ target: { checked: false, getAttribute: () => 'empty' } });
const out2 = win2.KintaiTimecard.html(ctx());
t('切ると描き直し・打刻の無い日を出さない（3日だけ）', rp === 1 && (out2.match(/class="ktc-pen"/g) || []).length === 3);

console.log('\n— 6. 端末に残さない・つなぎ —');
t('kintai-timecard.js は localStorage・sessionStorage を使わない', !/localStorage|sessionStorage/.test(SRC));
t('kintai.js: 部品が無い時は今までの画面（行のボタン＋personHtml）・紙は ktc-pp の personHtml', /var tcv = tcHtml\(p, a36, sel, acts\);/.test(K) && /\(tcv \? '<div class="cd ktc-cd no-print">' \+ tcv \+ '<\/div><div class="ktc-pp">' : '<div class="cd"><div class="row no-print">' \+ sel \+ acts \+ '<\/div>'\)/.test(K));
t('kintai.js: 描けない時は記録して今までの画面', /catch \(e\) \{ note\('timecard', e\); return ''; \}/.test(K));
t('kintai.html: kintai.js の前に読む・見た目のファイルは su-office-look.css の後', H.indexOf('kintai-timecard.js?v=') > 0 && H.indexOf('kintai-timecard.js?v=') < H.indexOf('kintai.js?v=') && H.indexOf('office-dense.css?v=') > H.indexOf('su-office-look.css?v='));
t('.gitignore で公開に入れる', /^!\/kintai-timecard\.js$/m.test(G) && /^!\/office-dense\.css$/m.test(G));

console.log('\n— 7. 計算の部品の見せるだけの値（sum.weeks・sum.legalFrameMin）—');
{
  const C = require(path.join(ROOT, 'kintai-calc.js'));
  const iso = (d, hm) => d + 'T' + hm + ':00+09:00';
  const dates = ['2025-12-08', '2025-12-09', '2025-12-10', '2025-12-11', '2025-12-12', '2025-12-13'];
  const schedule = dates.map((d) => ({ staff_id: 'sX1', work_date: d, seq: 1, office: 'facility', start_at: iso(d, '09:00'), end_at: iso(d, '18:00'), break_min: 60, kind: 'work', symbol: '日', paid_min: 0 }));
  let n = 0; const punches = [];
  dates.forEach((d) => { punches.push({ id: 'q' + (++n), staff_id: 'sX1', kind: 'in', at: iso(d, '09:00'), source: 'tablet', created_at: iso(d, '09:00') }); punches.push({ id: 'q' + (++n), staff_id: 'sX1', kind: 'out', at: iso(d, '18:00'), source: 'tablet', created_at: iso(d, '18:00') }); });
  const run = (cfg) => C.computeMonth({ ym: '2025-12', staff: [{ staff_id: 'sX1', name: '試験 甲', office: 'facility', emp_code: '9001' }], schedule, punches, days: [], config: cfg, now: Date.parse('2026-01-10T12:00:00+09:00') });
  const m1 = run({ variableMonth: false, weekStartDow: 0 }), s1 = m1.people[0].sum;
  const w1 = s1.weeks['2025-12-07'];
  t('変形なし: 6日×8時間の週は 適用前 48:00・週40時間で法定外 8:00', w1 && w1.inMin === 2880 && w1.overMin === 480, w1);
  t('変形なし: 週の法定外の合計は月の週40時間の法定外（weekOverMin）と同じ', Object.values(s1.weeks).reduce((a, w) => a + w.overMin, 0) === s1.weekOverMin, [s1.weekOverMin, s1.weeks]);
  t('労働基準時間: 31日の期間は 40時間×31÷7 の切り捨て（177:08）', s1.legalFrameMin === Math.floor(2400 * 31 / 7) && s1.legalFrameMin === 10628, s1.legalFrameMin);
  const m2 = run({ variableMonth: true, weekStartDow: 0 }), s2 = m2.people[0].sum;
  t('変形あり: 週の予定が48時間の週は、予定までは法定外にしない（0:00）・上限は 48:00', s2.weeks['2025-12-07'] && s2.weeks['2025-12-07'].overMin === 0 && s2.weeks['2025-12-07'].capMin === 2880, s2.weeks);
  {
    const dd2 = ['2025-12-28', '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03'];
    const sch2 = dd2.map((d) => ({ staff_id: 'sX1', work_date: d, seq: 1, office: 'facility', start_at: iso(d, '09:00'), end_at: iso(d, '18:00'), break_min: 60, kind: 'work', symbol: '日', paid_min: 0 }));
    const pu2 = []; dd2.forEach((d) => { pu2.push({ id: 'r' + (++n), staff_id: 'sX1', kind: 'in', at: iso(d, '09:00'), source: 'tablet', created_at: iso(d, '09:00') }); pu2.push({ id: 'r' + (++n), staff_id: 'sX1', kind: 'out', at: iso(d, '18:00'), source: 'tablet', created_at: iso(d, '18:00') }); });
    const m3 = C.computeMonth({ ym: '2026-01', staff: [{ staff_id: 'sX1', name: '試験 甲', office: 'facility', emp_code: '9001' }], schedule: sch2, punches: pu2, days: [], config: { variableMonth: false, weekStartDow: 0 }, now: Date.parse('2026-02-10T12:00:00+09:00') });
    const w3 = m3.people[0].sum.weeks['2025-12-28'];
    t('変形なし: 期間の初日をまたぐ週は前の月分の日（32:00）を leadMin に残し、法定外 16:00 は月の週の法定外と同じ', w3 && w3.inMin === 1440 && w3.leadMin === 1920 && w3.overMin === 960 && m3.people[0].sum.weekOverMin === 960, w3);
  }
  const snap = C.snapshotOf(m1);
  const row = (snap.rows || snap.people || snap)[0] || {};
  t('締めの控えには新しい2項目を入れない（給与と比べる値は変わらない）', JSON.stringify(snap).indexOf('legalFrameMin') < 0 && JSON.stringify(snap).indexOf('"weeks"') < 0, Object.keys(row));
}

{ /* 時間単位の有休の文（反証レビュー 2026-12-21・文は仮置き）: 取り込んだ月分は paidMin に足していないので「freee の集計の値」、取り込みでない月分は今の文のまま */
  const withHp = (imp) => TC.html(ctx({ p: Object.assign({}, p, { sum: Object.assign({}, p.sum, { hourlyPaidMin: 120 }, imp ? { imported: { source: 'freee_summary', id: null } } : {}) }) }));
  const own = withHp(false), imp = withHp(true);
  t('時間単位の有休: 取り込みでない月分は今の文「時間単位の有休（有休の時間に含む）」のまま', own.indexOf('時間単位の有休（有休の時間に含む）') >= 0 && own.indexOf('freee の集計の値') < 0);
  t('時間単位の有休: 取り込んだ月分は「時間単位の有休（freee の集計の値）」で、有休の時間に含むとは書かない', imp.indexOf('時間単位の有休（freee の集計の値）') >= 0 && imp.indexOf('有休の時間に含む') < 0 && imp.indexOf('2:00') >= 0);
  t('時間単位の有休が 0 の時はどちらの文も出さない（今の紙のまま）', out.indexOf('時間単位の有休') < 0);
}

console.log('\n結果: ' + pass + ' 合格 / ' + fail + ' 不合格');
if (fail) process.exit(1);
