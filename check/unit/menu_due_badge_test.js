/* menu_due_badge_test.js — メニューの「個別機能訓練計画書」タイルの期限の件数の札（2026-10-24 代表者の決定 案A）
   実行: node check/unit/menu_due_badge_test.js
   （画面を差し替えて試す時: INDEX_HTML=… TP_HTML=… node check/unit/menu_due_badge_test.js）
   守ること:
     1. 計画書が端末に残すのは件数と数えた日だけ（氏名・利用者Noを入れない）。一覧の絞込に関係なく「在籍デイ利用者」で数える
     2. 一覧の情報・名簿（入居者マスタ）・デイ利用者の判定（週間計画）の3つが読めた時だけ書く。現場端末では書かない
     3. メニューは読むだけ（書かない・送らない）。現場端末では読まない。形が違う・数えた日が今日より先・件数が整数でない時は出さない
        （メニューが端末に書くのは毬の柄だけで、su-menu.js の SUMenu.setBall を通す・2026-10-26 代表者の決定）
     4. 0件の項目は書かず、全部0件なら札を出さない（今と同じ見た目）
   ★日付・件数はすべて架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const INDEX = fs.readFileSync(process.env.INDEX_HTML || path.join(ROOT, 'index.html'), 'utf8');
const TPH = fs.readFileSync(process.env.TP_HTML || path.join(ROOT, 'training-plan.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

/* メニューの札の文字を作る純関数（印 DUE_TEXT_BEGIN〜END の間）を取り出す */
const B = INDEX.indexOf('DUE_TEXT_BEGIN'), E = INDEX.indexOf('/* DUE_TEXT_END */');
if (B < 0 || E < 0) { console.log('DUE_TEXT の印が見つからない'); process.exit(1); }
const fnSrc = INDEX.slice(INDEX.indexOf('function dueText', B), E);
const box = {};
vm.createContext(box);
vm.runInContext(fnSrc + '\nthis.dueText = dueText;', box);
const dueText = box.dueText;

/* 計画書の純関数層 */
const mark = TPH.indexOf('TP_PURE_MODULE');
const OPEN = TPH.indexOf('(function (global) {', mark);
const END = "})(typeof window !== 'undefined' ? window : this);";
const CLOSE = TPH.indexOf(END, OPEN);
if (mark < 0 || OPEN < 0 || CLOSE < 0) { console.log('TP_PURE_MODULE を切り出せない'); process.exit(1); }
const sb = {};
vm.createContext(sb);
vm.runInContext(TPH.slice(OPEN, CLOSE + END.length), sb);
const TP = sb.TP;

const J = (o) => JSON.stringify(o);
const TODAY = '2026-10-24';

console.log('\n— 1. 計画書が残す中身 —');
const rows = [
  { masterId: 'R0001', name: '架空 一郎', kana: 'かくう いちろう', isDaycare: true, active: true, latestPlanDate: '2026-06-01', nextDue: '2026-09-01' },   // 超過
  { masterId: 'R0002', name: '架空 二郎', kana: 'かくう じろう', isDaycare: true, active: true, latestPlanDate: '2026-08-01', nextDue: '2026-11-01' },   // 要注意（28日以内）
  { masterId: 'R0003', name: '架空 三郎', kana: 'かくう さぶろう', isDaycare: true, active: true, latestPlanDate: '' },                                  // 計画なし
  { masterId: 'R0004', name: '架空 四郎', kana: 'かくう しろう', isDaycare: true, active: true, latestPlanDate: '2026-10-01', nextDue: '2027-01-01' },   // 期限内
  { masterId: 'R0005', name: '架空 五郎', kana: 'かくう ごろう', isDaycare: false, active: true, latestPlanDate: '' },                                   // デイ利用者でない
  { masterId: 'R0006', name: '架空 六郎', kana: 'かくう ろくろう', isDaycare: true, active: true, dischargeDate: '2026-10-01', latestPlanDate: '' }      // 退去済み
];
const listDay = TP.buildAlerts(rows, { today: TODAY, warnDays: 28, dueRule: 'calendar', scope: 'day', sort: 'due' });
const sum = TP.menuDueSummary(listDay, TODAY);
t('在籍デイ利用者で数える（超過1・要注意1・計画なし1。デイでない方・退去済みの方は数えない）',
  !!sum && sum.overdue === 1 && sum.warn === 1 && sum.none === 1, sum);
t('残すのは v・at・overdue・warn・none の5つだけ', !!sum && Object.keys(sum).sort().join() === 'at,none,overdue,v,warn', sum && Object.keys(sum));
t('氏名・カナ・利用者Noを含まない', !/架空|かくう|R000/.test(J(sum)), sum);
t('今日が日付でなければ残さない（null）', TP.menuDueSummary(listDay, '') === null && TP.menuDueSummary(listDay, '2026/10/24') === null, '');
t('一覧が空なら全部0件', J(TP.menuDueSummary([], TODAY)) === J({ v: 1, at: TODAY, overdue: 0, warn: 0, none: 0 }), '');

console.log('\n— 2. 計画書が書く条件（字面） —');
const save = TPH.slice(TPH.indexOf('function saveMenuDue'), TPH.indexOf('function saveMenuDue') + 1100);
t('現場端末では書かない', /if \(isFieldDevice\(\)\) return;/.test(save), '');
t('一覧の情報・デイ利用者の判定・入居者マスタの名簿の3つが読めた時だけ書く（判定に注意が出ている・マスタを現場用の範囲でしか読めていない時も書かない）', /!IDX_OK \|\| !DAY_OK \|\| DAY_MSG \|\| ROSTER_SRC !== 'gas' \|\| !MASTER_OK \|\| !ROSTER\.length/.test(save), '');
t('一覧の情報の更新に失敗した方がいる間は書かない', /if \(Object\.keys\(IDX_PENDING\)\.length\) return;/.test(save), '');
t('在籍デイ利用者が0名なら書かない（中身の怪しい読み込みで前の件数を0件で上書きしない）', /if \(!list\.length\) return;/.test(save), '');
t('3つを読めた日が今日の時だけ書く（開きっぱなしの画面が前の日の中身を今日の日付で書かない）', /if \(LOADED_YMD !== today\) return;/.test(save) && /LOADED_YMD = \(IDX_OK && DAY_OK && ROSTER_SRC === 'gas'\) \? todayYmd\(\) : '';/.test(TPH), '');
t('一覧の絞込（tp_listFilter）ではなく、在籍デイ利用者（scope day）で数える', /scope: 'day'/.test(save) && !/LS\.filter/.test(save), '');
t('書く鍵は tp_menu_due だけ', /var MENU_DUE_KEY = 'tp_menu_due';/.test(TPH) && /localStorage\.setItem\(MENU_DUE_KEY, JSON\.stringify\(sum\)\)/.test(save), '');
t('一覧を描くたびに件数を更新する（renderList の先頭）', /function renderList\(\) \{\s*renderBanners\(\);\s*renderIndexChip\(\);\s*saveMenuDue\(\);/.test(TPH), '');
t('一覧とメニューの件数は同じ行（baseRows）から作る', /function listRows\(\) \{[\s\S]{0,120}TP\.buildAlerts\(baseRows\(\)/.test(TPH) && /TP\.buildAlerts\(baseRows\(\), \{/.test(save), '');

console.log('\n— 3. メニューの札の文字 —');
const ok = (o) => J(Object.assign({ v: 1, at: '2026-10-24', overdue: 0, warn: 0, none: 0 }, o));
t('超過・要注意・計画なしを語で書き、数えた日を添える', dueText(ok({ overdue: 1, warn: 3, none: 2 }), TODAY) === '超過1・要注意3・計画なし2（10/24時点）', dueText(ok({ overdue: 1, warn: 3, none: 2 }), TODAY));
t('0件の項目は書かない', dueText(ok({ warn: 3 }), TODAY) === '要注意3（10/24時点）', dueText(ok({ warn: 3 }), TODAY));
t('全部0件なら出さない（今と同じ見た目）', dueText(ok({}), TODAY) === '', '');
t('前の日に数えた件数は、その日付のまま出す', dueText(ok({ overdue: 2, at: '2026-10-03' }), TODAY) === '超過2（10/3時点）', dueText(ok({ overdue: 2, at: '2026-10-03' }), TODAY));
t('数えた日が今日より先なら出さない（端末の時計のずれ・壊れた値）', dueText(ok({ overdue: 1, at: '2026-10-25' }), TODAY) === '', '');
t('形が違う時は出さない（JSON でない・版が違う・日付が無い）',
  dueText('{', TODAY) === '' && dueText('null', TODAY) === '' && dueText(J({ v: 2, at: TODAY, overdue: 1, warn: 0, none: 0 }), TODAY) === '' &&
  dueText(J({ v: 1, overdue: 1, warn: 0, none: 0 }), TODAY) === '', '');
t('件数が整数でない・負・文字なら出さない',
  dueText(ok({ overdue: 1.5 }), TODAY) === '' && dueText(ok({ overdue: -1 }), TODAY) === '' &&
  dueText(J({ v: 1, at: TODAY, overdue: '1', warn: 0, none: 0 }), TODAY) === '' && dueText(J({ v: 1, at: TODAY, overdue: 1, warn: 0 }), TODAY) === '', '');
t('今日が日付でなければ出さない', dueText(ok({ overdue: 1 }), '') === '', '');
t('年が違う時は年も書く（去年の同じ月日と読み違えない）', dueText(ok({ overdue: 1, at: '2025-11-01' }), TODAY) === '超過1（2025/11/1時点）', dueText(ok({ overdue: 1, at: '2025-11-01' }), TODAY));
t('ありえない月日（0月0日・13月）は出さない', dueText(ok({ overdue: 1, at: '2026-00-00' }), TODAY) === '' && dueText(ok({ overdue: 1, at: '2025-13-01' }), TODAY) === '', '');
t('氏名などを入れられても札に出さない（件数と日付の項目しか読まない）', !/架空/.test(dueText(J({ v: 1, at: TODAY, overdue: 1, warn: 0, none: 0, name: '架空 一郎' }), TODAY)), '');

console.log('\n— 4. メニューの読み方（字面） —');
const badge = INDEX.slice(INDEX.indexOf('function dueBadge'), INDEX.indexOf('function dueBadge') + 600);
t('現場端末（is-field）では読まない', /classList\.contains\('is-field'\)\) return null;/.test(badge), '');
t('読めない・壊れている時は札を出さない（例外を外に出さない）', /\} catch \(e\) \{ return null; \}/.test(badge), '');
t('札の文字は textContent で入れる（el を使う）', /el\('span', 'due', txt\)/.test(badge), '');
t('メニューは端末の保存領域へ直接書かない・通信しない（書くのは毬の柄だけで SUMenu.setBall を通す）', !/localStorage\.(setItem|removeItem|clear)\(/.test(INDEX) && !/fetch\(|XMLHttpRequest/.test(INDEX)
  && (INDEX.match(/SUMenu\.setBall\(/g) || []).length === 1 && !/tp_menu_due/.test(INDEX.slice(INDEX.indexOf('function drawBall'), INDEX.indexOf('function drawBall') + 2000)), '');
const def = JSON.parse(INDEX.slice(INDEX.indexOf('>', INDEX.indexOf('id="menuDef"')) + 1, INDEX.indexOf('</script>', INDEX.indexOf('id="menuDef"'))));
const tiles = def.sections.flatMap((s) => s.tiles);
const withDue = tiles.filter((x) => x.due);
/* 2026-11-11: 入居者マスタのタイルに、薬情の見直し待ちの数の札（管理者だけ）を足した（代表者の決定）。入居者マスタのタイルは
   事務所専用の印を持たないが、札は現場端末では読まず（dueBadge）、控えの admin の印があり管理者のログインの時だけ出す（dueText）ので、
   「事務所専用のタイルだけ」の決まりを「事務所専用か、管理者だけに出す札か」に広げた */
/* 2026-11-14: 未送信の一覧のタイルに、一覧の画面が残した件数の札を足した（代表者の決定）。未送信の一覧は現場端末でも出すタイルだが、
   札は件数と数えた日だけの鍵で、ほかの札と同じく現場端末では読まない（dueBadge）ので、入居者マスタと同じく「事務所専用」の決まりの外に置く */
/* 2026-12-13: 接続設定のタイルに、毎朝の接続の確かめの食い違いの系統の数の札を足した（本人指示・管理者だけの札）。
   接続設定は区分（設定）ごと事務所専用で、タイルに officeOnly を持たないので、入居者マスタ・未送信の一覧と同じく事務所専用の決まりの外に置く */
/* 2026-12-13: 消耗品管理のタイルに、入金の予定日を過ぎても入金を確かめていない数の札を足した（本人指示）。消耗品管理は職員も現場端末で入出庫を入れるので
   officeOnly を持たないが、札は現場端末では読まず（dueBadge）、事務所・管理者のログインの時だけ出す（dueText）ので、同じく事務所専用の決まりの外に置く */
/* 2026-12-31: 職員マスタのタイルに、介護福祉士の割合（通所）が線に近い時の札を足した（本人指示・管理者だけの札）ので 11→12 */
t('札を出すのは個別機能訓練計画書と採用管理（2026-10-29）と入居者マスタ（2026-11-11・管理者だけの札）と設備・修繕の記録と担当者会議の記録（2026-11-13）と未送信の一覧（2026-11-14）と受診連絡（2026-11-28）と事故報告書（2026-12-06）と接続設定（2026-12-13・管理者だけの札）と消耗品管理（2026-12-13・事務所・管理者の札）と週間計画俯瞰（2026-12-17・受入れ案内・管理者だけの札）のタイルだけ',
  withDue.length === 12 && withDue.some((x) => x.href === 'staff-master.html' && x.due === 'stf_menu_due') && withDue.some((x) => x.href === 'visit-overview.html' && x.due === 'so_menu_due') && withDue.some((x) => x.href === 'supplies.html' && x.due === 'sup_menu_due') && withDue.some((x) => x.href === 'connection-settings.html' && x.due === 'cs_health_log') && withDue.some((x) => x.href === 'accident-report.html' && x.due === 'acc_menu_due') && withDue.some((x) => x.href === 'equip-log.html' && x.due === 'eql_menu_due')
  && withDue.some((x) => x.href === 'hospital-visit.html' && x.due === 'hv_menu_due')
  && withDue.some((x) => x.href === 'unsent.html' && x.due === 'unsent_menu_due')
  && withDue.some((x) => x.href === 'care-meeting.html' && x.due === 'cm_menu_due') && withDue.filter((x) => x.href !== 'resident-master.html' && x.href !== 'unsent.html' && x.href !== 'connection-settings.html' && x.href !== 'supplies.html' && x.href !== 'visit-overview.html' && x.href !== 'accident-report.html').every((x) => x.officeOnly === true)
  /* 事故報告書は 2026-12-18 本人指示「事務所と同じに全部」で現場にも出す（札は今までどおり現場端末では読まない＝メニューの is-field の止め） */
  && withDue.some((x) => x.href === 'accident-report.html' && !x.officeOnly)
  && withDue.some((x) => x.href === 'training-plan.html' && x.due === 'tp_menu_due')
  && withDue.some((x) => x.href === 'ats.html' && x.due === 'ats_menu_due' && x.adminOnly === true)
  && withDue.some((x) => x.href === 'resident-master.html' && x.due === 'rm_yjrev_due'), withDue);
/* 受診連絡（2026-11-28 本人「推奨」）: 結果がまだの受診の件数と数えた日だけ。0件は出さない・形が違えば出さない */
const hv = (o) => JSON.stringify(Object.assign({ v: 1, at: '2026-10-24', hv: true, wait: 2 }, o));
t('受診連絡: 結果まだn（m/d時点）', dueText(hv({}), TODAY) === '結果まだ2（10/24時点）', dueText(hv({}), TODAY));
t('受診連絡: 0件・数でない・印が違う時は出さない', dueText(hv({ wait: 0 }), TODAY) === '' && dueText(hv({ wait: '2' }), TODAY) === ''
  && dueText(hv({ wait: 1.5 }), TODAY) === '' && dueText(hv({ hv: 'yes' }), TODAY) === '', '');
/* 薬情の見直し待ち（2026-11-11 代表者の決定）: 入居者マスタが管理者のログインで数え、件数と日付だけを残す。メニューは管理者にだけ出す */
const rv = (o) => JSON.stringify(Object.assign({ v: 1, at: '2026-10-24', admin: true, review: 2 }, o));
t('見直し待ち: 管理者のログインの時だけ「見直し待ちn（日付時点）」', dueText(rv({}), TODAY, 'admin') === '見直し待ち2（10/24時点）', dueText(rv({}), TODAY, 'admin'));
t('見直し待ち: 事務所・現場・ログインしていない・役割が分からない時は出さない',
  ['office', 'field', null, undefined, 'pending', 'unsure'].every((r) => dueText(rv({}), TODAY, r) === ''), '');
t('見直し待ち: 0件・形の違う数・admin の印が無い控えは出さない',
  dueText(rv({ review: 0 }), TODAY, 'admin') === '' && dueText(rv({ review: 1.5 }), TODAY, 'admin') === '' && dueText(rv({ review: '2' }), TODAY, 'admin') === ''
  && dueText(rv({ review: -1 }), TODAY, 'admin') === '' && dueText(rv({ admin: false }), TODAY, 'admin') === '' && dueText(rv({ admin: 'true' }), TODAY, 'admin') === '', '');
t('見直し待ち: 数えた日が今日より先なら出さない・前の日はその日付のまま', dueText(rv({ at: '2026-10-25' }), TODAY, 'admin') === ''
  && dueText(rv({ at: '2026-10-03' }), TODAY, 'admin') === '見直し待ち2（10/3時点）', '');
t('見直し待ち: admin の印は計画書の控えに混ぜても管理者以外には出さない', dueText(rv({ overdue: 3 }), TODAY, 'office') === '', '');
t('札の文字には今の役割を渡す', /dueText\(raw, todayYmd\(\), role\)/.test(INDEX), '');
t('今までの札は役割を渡さなくても今までどおり', dueText(ok({ overdue: 1 }), TODAY, 'office') === '超過1（10/24時点）', '');
/* 採用管理の保管期限（2026-10-29 本人指示）: 端末に残すのは期限の日付だけ。メニューが今日の日付で数える */
const ex = (dates, at) => J({ v: 1, at: at || TODAY, overdue: 0, warn: 0, none: 0, expire: dates });
t('保管期限: 今日より前の日付の数を「保管期限切れn」と書く（今日の日付ちょうどはまだ切れていない）',
  dueText(ex(['2026-10-01', '2026-10-23', '2026-10-24', '2026-11-30']), TODAY) === '保管期限切れ2（10/24時点）', dueText(ex(['2026-10-01', '2026-10-23', '2026-10-24', '2026-11-30']), TODAY));
t('保管期限: 前に数えた日のままでも、今日の日付で期限を過ぎた分が出る（採用管理を開かない日が続いても札が出る）',
  dueText(ex(['2026-10-10', '2026-10-20'], '2026-10-01'), TODAY) === '保管期限切れ2（10/1時点）', dueText(ex(['2026-10-10', '2026-10-20'], '2026-10-01'), TODAY));
t('保管期限: 期限を過ぎた方がいなければ出さない・空の並びも出さない', dueText(ex(['2026-10-24', '2027-01-01']), TODAY) === '' && dueText(ex([]), TODAY) === '', '');
t('保管期限: 形の違う日付・並びでない・2000件を超える時は出さない（壊れた値で札を出さない）',
  dueText(ex(['2026-10-01', '甲野']), TODAY) === '' && dueText(ex(['2026-13-01']), TODAY) === '' && dueText(ex([20261001]), TODAY) === ''
  && dueText(ex('2026-10-01'), TODAY) === '' && dueText(ex(Array(2001).fill('2026-10-01')), TODAY) === '', '');
t('札の色は変数で持ち、白地で 7:1 以上（--due-tx: #a50e0e）', /--due-tx: #a50e0e;/.test(INDEX) && /\.tile \.due \{[^}]*color: var\(--due-tx\)/.test(INDEX), '');
t('「戻る」で戻った時（pageshow の persisted）と、別のタブで件数が書き換わった時（storage）に札だけ付け直す', /addEventListener\('pageshow', function \(e\) \{ if \(e\.persisted\) refreshDue\(\); \}\)/.test(INDEX) && /addEventListener\('storage', function \(e\) \{\s*if \(!e\.key \|\| \(\/\^\[a-z0-9_\]\{1,40\}\$\/\.test\(e\.key\) && main\.querySelector\('a\.tile\[data-due="' \+ e\.key \+ '"\]'\)\)\) refreshDue\(\);/.test(INDEX), '');
t('付け直しは札のあるタイル（data-due）だけを読み、古い札を外してから付ける', /querySelectorAll\('a\.tile\[data-due\]'\)/.test(INDEX) && /if \(old\) tiles\[i\]\.removeChild\(old\);/.test(INDEX), '');

/* 設備・修繕の記録（2026-11-13 代表者の指示）: 設備の記録が事務所PCで数えた期限切れ・30日以内・法定の期限切れの数と数えた日だけを残す。
   ★日付は固定（TODAY = 2026-10-24） */
const BOX = (() => { const s = INDEX.slice(B, E); const b2 = {}; vm.createContext(b2); vm.runInContext(s.slice(s.indexOf('function dueText')) + '\nthis.dueLegal = dueLegal;', b2); return b2; })();
const dueLegal = BOX.dueLegal;
const eq = (o) => J(Object.assign({ v: 1, at: '2026-10-24', eq: true, overdue: 2, soon: 3, legal: 1 }, o));
t('設備: 「期限切れn・30日以内n（日付時点）」と書く', dueText(eq({}), TODAY, 'office') === '期限切れ2・30日以内3（10/24時点）', dueText(eq({}), TODAY, 'office'));
t('設備: 0件の項目は書かない・全部0件なら札を出さない（今と同じ見た目）',
  dueText(eq({ overdue: 0, legal: 0 }), TODAY) === '30日以内3（10/24時点）' && dueText(eq({ soon: 0 }), TODAY) === '期限切れ2（10/24時点）'
  && dueText(eq({ overdue: 0, soon: 0, legal: 0 }), TODAY) === '' && dueLegal(eq({ overdue: 0, soon: 0, legal: 0 }), TODAY) === '', '');
t('設備: 法定の期限切れは別の赤の札の文字「法定の期限切れn」・0件なら出さない',
  dueLegal(eq({}), TODAY) === '法定の期限切れ1' && dueLegal(eq({ legal: 0 }), TODAY) === '' && dueLegal(ok({ overdue: 1 }), TODAY) === '', dueLegal(eq({}), TODAY));
t('設備: 形の違う数・法定が期限切れより多い・eq の印の違う控えは出さない（どちらの札も）',
  [{ overdue: 1.5 }, { soon: '3' }, { legal: -1 }, { legal: 3 }, { eq: 'true' }, { soon: undefined }, { overdue: 10000 }].every((o) => dueText(eq(o), TODAY) === '' && dueLegal(eq(o), TODAY) === ''), '');
t('設備: 数えた日が今日より先なら出さない・前の日はその日付のまま',
  dueText(eq({ at: '2026-10-25' }), TODAY) === '' && dueLegal(eq({ at: '2026-10-25' }), TODAY) === '' && dueText(eq({ at: '2026-10-03' }), TODAY) === '期限切れ2・30日以内3（10/3時点）', '');
/* 点検の指摘（2026-12-13 本人指示）: find（指摘が残っている設備）・findOver（そのうち直す期限切れ）。鍵の無い前の控えは今までどおり */
t('設備の指摘: 件数の札に「指摘の残りn」を足す・赤の札に「直す期限切れの指摘n」を足す',
  dueText(eq({ find: 3, findOver: 1 }), TODAY) === '期限切れ2・30日以内3・指摘の残り3（10/24時点）' && dueLegal(eq({ find: 3, findOver: 1 }), TODAY) === '法定の期限切れ1・直す期限切れの指摘1',
  [dueText(eq({ find: 3, findOver: 1 }), TODAY), dueLegal(eq({ find: 3, findOver: 1 }), TODAY)]);
t('設備の指摘: 指摘だけの時も出す（期限・法定が0件でも）・直す期限切れだけで赤の札を出す',
  dueText(eq({ overdue: 0, soon: 0, legal: 0, find: 2, findOver: 0 }), TODAY) === '指摘の残り2（10/24時点）' && dueLegal(eq({ overdue: 0, soon: 0, legal: 0, find: 2, findOver: 0 }), TODAY) === ''
  && dueLegal(eq({ overdue: 0, soon: 0, legal: 0, find: 2, findOver: 2 }), TODAY) === '直す期限切れの指摘2', '');
t('設備の指摘: 0件は書かない・鍵の無い前の控えは今までどおり',
  dueText(eq({ find: 0, findOver: 0 }), TODAY) === '期限切れ2・30日以内3（10/24時点）' && dueLegal(eq({ find: 0, findOver: 0 }), TODAY) === '法定の期限切れ1'
  && dueText(eq({ overdue: 0, soon: 0, legal: 0, find: 0, findOver: 0 }), TODAY) === '', '');
t('設備の指摘: 形の違う数・片方だけ・期限切れが残りより多い控えは出さない（どちらの札も）',
  [{ find: 1 }, { findOver: 0 }, { find: 1, findOver: 2 }, { find: '1', findOver: 0 }, { find: 1.5, findOver: 0 }, { find: -1, findOver: 0 }, { find: 1, findOver: null }]
    .every((o) => dueText(eq(o), TODAY) === '' && dueLegal(eq(o), TODAY) === ''), '');
t('設備の指摘 fdue: 今日の日付で直す期限切れを数え直す（数えた日より後に過ぎた分も赤の札に・今日が期限の日はまだ）',
  dueLegal(eq({ legal: 0, find: 3, findOver: 0, fdue: ['2026-10-20', '2026-10-23', '2026-10-24'] }), TODAY) === '直す期限切れの指摘2'
  && dueLegal(eq({ legal: 0, find: 2, findOver: 2, fdue: ['2026-10-24', '2026-11-30'] }), TODAY) === ''
  && dueText(eq({ find: 3, findOver: 0, fdue: ['2026-10-20'] }), TODAY) === '期限切れ2・30日以内3・指摘の残り3（10/24時点）', dueLegal(eq({ legal: 0, find: 3, findOver: 0, fdue: ['2026-10-20', '2026-10-23', '2026-10-24'] }), TODAY));
t('設備の指摘 fdue: 形が違う（配列でない・日付でない・残りの数より多い）時は全部出さない',
  [{ find: 1, findOver: 0, fdue: '2026-10-01' }, { find: 1, findOver: 0, fdue: ['10/01'] }, { find: 1, findOver: 0, fdue: [1] }, { find: 1, findOver: 0, fdue: ['2026-10-01', '2026-10-02'] }]
    .every((o) => dueText(eq(o), TODAY) === '' && dueLegal(eq(o), TODAY) === ''), '');
t('設備の指摘: 数えた日が今日より先なら出さない', dueText(eq({ at: '2026-10-25', find: 1, findOver: 1 }), TODAY) === '' && dueLegal(eq({ at: '2026-10-25', find: 1, findOver: 1 }), TODAY) === '', '');
/* 薬情の見直しの期限切れ（2026-11-13 代表者の決定）: 控えは v:2 で overdue（review の内数）を持つ。赤の札「期限切れn」は管理者だけ。v:1 の控えも読む */
const rv2 = (o) => J(Object.assign({ v: 2, at: '2026-10-24', admin: true, review: 3, overdue: 1 }, o));
t('見直し v:2: 件数の札は今までどおり「見直し待ちn」・赤の札は「期限切れn」', dueText(rv2({}), TODAY, 'admin') === '見直し待ち3（10/24時点）' && dueLegal(rv2({}), TODAY, 'admin') === '期限切れ1',
  [dueText(rv2({}), TODAY, 'admin'), dueLegal(rv2({}), TODAY, 'admin')]);
t('見直し v:2: 管理者でない時はどちらも出さない', ['office', 'field', null, undefined, 'pending'].every((r) => dueText(rv2({}), TODAY, r) === '' && dueLegal(rv2({}), TODAY, r) === ''), '');
t('見直し v:2: 期限切れ0件なら赤の札は出さない・overdue が review より多い・形が違う控えは両方出さない',
  dueLegal(rv2({ overdue: 0 }), TODAY, 'admin') === '' && dueText(rv2({ overdue: 0 }), TODAY, 'admin') === '見直し待ち3（10/24時点）'
  && [{ overdue: 4 }, { overdue: 1.5 }, { overdue: '1' }, { overdue: -1 }, { overdue: undefined }, { admin: false }, { admin: 'true' }]
    .every((o) => dueText(rv2(o), TODAY, 'admin') === '' && dueLegal(rv2(o), TODAY, 'admin') === ''), '');
t('見直し v:2: 数えた日が今日より先なら出さない', dueText(rv2({ at: '2026-10-25' }), TODAY, 'admin') === '' && dueLegal(rv2({ at: '2026-10-25' }), TODAY, 'admin') === '', '');
t('見直し v:1（古い控え）は今までどおり読み、赤の札は出さない', dueText(rv({}), TODAY, 'admin') === '見直し待ち2（10/24時点）' && dueLegal(rv({ overdue: 1 }), TODAY, 'admin') === '', '');
t('v:2 は admin の印の控えだけ（計画書・設備の形の v:2 は出さない）', dueText(J({ v: 2, at: '2026-10-24', overdue: 1, warn: 0, none: 0 }), TODAY, 'admin') === '', '');
t('メニューの赤の札は今のログインの役割を渡して読む', /dueLegal\(raw, todayYmd\(\), role\)/.test(INDEX), '');
t('設備: 壊れた控え・版の違う控えは出さない', dueText('{壊れ', TODAY) === '' && dueLegal('{壊れ', TODAY) === '' && dueLegal(eq({ v: 2 }), TODAY) === '', '');
t('設備: 赤の札は地が --due-tx・文字が白（白と #a50e0e で約 7.9:1）', /\.tile \.due\.legal \{[^}]*color: #fff;[^}]*background: var\(--due-tx\)/.test(INDEX), '');
t('設備: 赤の札は件数の札と同じ守り（現場端末では読まない・鍵の形を確かめる）で付け、付け直しでも外す',
  /function dueLegalBadge\(key\) \{[\s\S]{0,200}is-field[\s\S]{0,120}\^\[a-z0-9_\]\{1,40\}\$/.test(INDEX) && /var oldL = tiles\[i\]\.querySelector\('\.due'\);\s*if \(oldL\) tiles\[i\]\.removeChild\(oldL\);/.test(INDEX), '');

/* 担当者会議の記録（2026-11-13 代表者の決定・台帳 CM-02）: 前回から6か月の分だけ。注記「6か月の分だけ」を付ける */
const cm = (o) => J(Object.assign({ v: 1, at: '2026-10-24', cm: true, overdue: 2, soon: 3 }, o));
t('担当者会議: 「期限切れn・30日以内n（6か月の分だけ・日付時点）」と書く', dueText(cm({}), TODAY, 'office') === '期限切れ2・30日以内3（6か月の分だけ・10/24時点）', dueText(cm({}), TODAY, 'office'));
t('担当者会議: 0件の項目は書かない・全部0件なら札を出さない（今と同じ見た目）',
  dueText(cm({ overdue: 0 }), TODAY) === '30日以内3（6か月の分だけ・10/24時点）' && dueText(cm({ soon: 0 }), TODAY) === '期限切れ2（6か月の分だけ・10/24時点）'
  && dueText(cm({ overdue: 0, soon: 0 }), TODAY) === '', '');
t('担当者会議: 形の違う数・印の違う控え・数えた日が先の控えは出さない・赤の札は出さない',
  [{ overdue: 1.5 }, { soon: '3' }, { overdue: -1 }, { cm: 'true' }, { soon: undefined }, { at: '2026-10-25' }, { v: 2 }].every((o) => dueText(cm(o), TODAY) === '')
  && dueLegal(cm({}), TODAY) === '', '');
t('担当者会議（次回の候補日・2026-12-09）: cand の控えは「次回の会議 候補日を過ぎたn・30日以内n（認定の更新と6か月・日付時点）」と書く',
  dueText(cm({ cand: true, cOver: 1, cSoon: 4 }), TODAY) === '次回の会議 候補日を過ぎた1・30日以内4（認定の更新と6か月・10/24時点）'
  && dueText(cm({ cand: true, cOver: 0, cSoon: 4 }), TODAY) === '次回の会議 30日以内4（認定の更新と6か月・10/24時点）'
  && dueText(cm({ cand: true, cOver: 0, cSoon: 0 }), TODAY) === '', dueText(cm({ cand: true, cOver: 1, cSoon: 4 }), TODAY));
t('担当者会議（次回の候補日）: cand の形が違えば出さない（6か月の数へ戻さない）・氏名の鍵があっても文に出さない',
  [{ cand: 'true', cOver: 1, cSoon: 1 }, { cand: true, cOver: 1.5, cSoon: 0 }, { cand: true, cOver: 1 }, { cand: true, cOver: -1, cSoon: 0 }].every((o) => dueText(cm(o), TODAY) === '')
  && dueText(cm({ cand: true, cOver: 1, cSoon: 0, name: '架空 太郎' }), TODAY).indexOf('架空') < 0, '');
t('担当者会議: 年が違う時は年も書く', dueText(cm({ at: '2025-12-30' }), TODAY) === '期限切れ2・30日以内3（6か月の分だけ・2025/12/30時点）', dueText(cm({ at: '2025-12-30' }), TODAY));

/* 担当者会議の期限を過ぎた会議（2026-12-12 本人指示）: 控えの late（人数）・lateR（理由の記録の人数）から赤の札を作る */
t('担当者会議: late がある時は赤の札「会議の期限を過ぎたn（理由の記録m）」', dueLegal(cm({ late: 2, lateR: 1 }), TODAY, 'office') === '会議の期限を過ぎた2（理由の記録1）'
  && dueLegal(cm({ late: 2, lateR: 0 }), TODAY, 'admin') === '会議の期限を過ぎた2', dueLegal(cm({ late: 2, lateR: 1 }), TODAY, 'office'));
t('担当者会議: 赤の札は事務所・管理者だけ（ログインしていない・現場・役割がまだ分からない時は出さない）', ['field', 'pending', '', null, undefined].every((r) => dueLegal(cm({ late: 2, lateR: 0 }), TODAY, r) === ''), '');
t('担当者会議: late が 0・鍵の無い前の控えは赤の札を出さない（黒の札は今までどおり）', dueLegal(cm({ late: 0, lateR: 0 }), TODAY, 'office') === '' && dueLegal(cm({}), TODAY, 'office') === ''
  && dueText(cm({ late: 2, lateR: 1 }), TODAY) === '期限切れ2・30日以内3（6か月の分だけ・10/24時点）', '');
t('担当者会議: 形が違う・理由の記録が人数より多い・数えた日が先の控えは赤の札を出さない',
  [{ late: 1.5, lateR: 0 }, { late: '2', lateR: 0 }, { late: 2 }, { late: 1, lateR: 2 }, { late: -1, lateR: 0 }, { late: 2, lateR: 0, at: '2026-10-25' }, { late: 2, lateR: 0, cm: 'true' }]
    .every((o) => dueLegal(cm(o), TODAY, 'office') === ''), '');
t('担当者会議: 赤の札に氏名を出さない', dueLegal(cm({ late: 1, lateR: 0, name: '架空 太郎' }), TODAY, 'office') === '会議の期限を過ぎた1', '');

/* 担当者会議のサービスの変更の反映（2026-12-15 本人指示）: 控えの refl（反映されていない変更の数）・reflR（理由を残した数）。管理者だけ赤の札の後ろに足す */
t('担当者会議: refl は管理者にだけ「反映されていない変更n」を出し、late と並べる', dueLegal(cm({ refl: 3, reflR: 1 }), TODAY, 'admin') === '反映されていない変更3'
  && dueLegal(cm({ late: 2, lateR: 0, refl: 1, reflR: 0 }), TODAY, 'admin') === '会議の期限を過ぎた2・反映されていない変更1', dueLegal(cm({ late: 2, lateR: 0, refl: 1, reflR: 0 }), TODAY, 'admin'));
t('担当者会議: refl は事務所・現場・ログインしていない時は出さない（late は事務所に今までどおり）', ['office', 'field', 'pending', '', null].every((r) => dueLegal(cm({ refl: 3, reflR: 0 }), TODAY, r) === '')
  && dueLegal(cm({ late: 2, lateR: 0, refl: 3, reflR: 0 }), TODAY, 'office') === '会議の期限を過ぎた2', '');
t('担当者会議: refl が 0・形が違う時は refl の分を出さない（late は残す）', dueLegal(cm({ refl: 0, reflR: 2 }), TODAY, 'admin') === ''
  && [{ refl: 1.5, reflR: 0 }, { refl: '2', reflR: 0 }, { refl: 2 }, { refl: -1, reflR: 0 }].every((o) => dueLegal(cm(o), TODAY, 'admin') === '')
  && dueLegal(cm({ late: 1, lateR: 0, refl: 'x', reflR: 0 }), TODAY, 'admin') === '会議の期限を過ぎた1'
  && dueLegal(cm({ refl: 2, reflR: 0, at: '2026-10-25' }), TODAY, 'admin') === '', '');
t('担当者会議: refl を足しても黒の札の文は変えない', dueText(cm({ refl: 2, reflR: 1 }), TODAY) === '期限切れ2・30日以内3（6か月の分だけ・10/24時点）', dueText(cm({ refl: 2, reflR: 1 }), TODAY));

/* 担当者会議の出席できない方への照会（2026-12-20 本人指示）: 控えの inq（回答の期限を過ぎた照会の数）。管理者だけ赤の札の後ろに足す */
t('担当者会議: inq は管理者にだけ「回答の届いていない照会n」を出し、late・refl と並べる', dueLegal(cm({ inq: 2 }), TODAY, 'admin') === '回答の届いていない照会2'
  && dueLegal(cm({ late: 2, lateR: 0, refl: 1, reflR: 0, inq: 3 }), TODAY, 'admin') === '会議の期限を過ぎた2・反映されていない変更1・回答の届いていない照会3', dueLegal(cm({ late: 2, lateR: 0, refl: 1, reflR: 0, inq: 3 }), TODAY, 'admin'));
t('担当者会議: inq は事務所・現場・ログインしていない時は出さない（late は事務所に今までどおり）', ['office', 'field', 'pending', '', null].every((r) => dueLegal(cm({ inq: 3 }), TODAY, r) === '')
  && dueLegal(cm({ late: 2, lateR: 0, inq: 3 }), TODAY, 'office') === '会議の期限を過ぎた2', '');
t('担当者会議: inq が 0・形が違う・数えた日が先の時は inq の分を出さない（late は残す）', dueLegal(cm({ inq: 0 }), TODAY, 'admin') === ''
  && [{ inq: 1.5 }, { inq: '2' }, { inq: -1 }, { inq: null }].every((o) => dueLegal(cm(o), TODAY, 'admin') === '')
  && dueLegal(cm({ late: 1, lateR: 0, inq: 'x' }), TODAY, 'admin') === '会議の期限を過ぎた1'
  && dueLegal(cm({ inq: 2, at: '2026-10-25' }), TODAY, 'admin') === '', '');
t('担当者会議: inq を足しても黒の札の文は変えない', dueText(cm({ inq: 2 }), TODAY) === '期限切れ2・30日以内3（6か月の分だけ・10/24時点）', dueText(cm({ inq: 2 }), TODAY));

/* 事故報告書（2026-12-06 本人指示）: 提出の期限の日付と期限なしの件数だけ。メニューが今日の日付で数える */
const acc = (o) => JSON.stringify(Object.assign({ v: 1, at: '2026-10-24', acc: true, due: ['2026-10-20', '2026-10-22', '2026-10-27', '2026-11-30'], open: 1 }, o));
t('事故報告書: 「期限切れa・次はあとd日・期限を数えられないn（m/d時点）」', dueText(acc({}), TODAY) === '期限切れ2・次はあと3日・期限を数えられない1（10/24時点）', dueText(acc({}), TODAY));
t('事故報告書: 今日が期限なら「今日まで」・今日ちょうどは期限切れに数えない', dueText(acc({ due: ['2026-10-24'], open: 0 }), TODAY) === '今日まで（10/24時点）', dueText(acc({ due: ['2026-10-24'], open: 0 }), TODAY));
t('事故報告書: 前に数えた控えでも今日の日付で数える（日数は今日から）', dueText(acc({ at: '2026-10-01', due: ['2026-10-23', '2026-10-30'], open: 0 }), TODAY) === '期限切れ1・次はあと6日（10/1時点）', dueText(acc({ at: '2026-10-01', due: ['2026-10-23', '2026-10-30'], open: 0 }), TODAY));
t('事故報告書: 年またぎ（12/30 に 1/2 の期限はあと3日）', dueText(acc({ at: '2026-12-30', due: ['2027-01-02'], open: 0 }), '2026-12-30') === '次はあと3日（12/30時点）', dueText(acc({ at: '2026-12-30', due: ['2027-01-02'], open: 0 }), '2026-12-30'));
t('事故報告書: 期限なしの件数だけでも出す・何も無ければ出さない', dueText(acc({ due: [], open: 2 }), TODAY) === '期限を数えられない2（10/24時点）' && dueText(acc({ due: [], open: 0 }), TODAY) === '', dueText(acc({ due: [], open: 2 }), TODAY));
/* 再発防止策（2026-12-07 本人指示）: mDue は今日より前を「策の期限切れ」、mRev は今日以前を「策の見直し」。鍵の無い前の控えは今までどおり */
t('事故報告書: 策の期限切れ（今日ちょうどは数えない）と策の見直し（今日を含む）を足す', dueText(acc({ due: [], open: 0, mDue: ['2026-10-23', '2026-10-24', '2026-11-01'], mRev: ['2026-10-24', '2026-10-25'] }), TODAY) === '策の期限切れ1・策の見直し1（10/24時点）',
  dueText(acc({ due: [], open: 0, mDue: ['2026-10-23', '2026-10-24', '2026-11-01'], mRev: ['2026-10-24', '2026-10-25'] }), TODAY));
t('事故報告書: 提出の期限の札の後ろに策の札を並べる', dueText(acc({ mDue: ['2026-10-01'], mRev: ['2026-10-01'] }), TODAY) === '期限切れ2・次はあと3日・期限を数えられない1・策の期限切れ1・策の見直し1（10/24時点）', dueText(acc({ mDue: ['2026-10-01'], mRev: ['2026-10-01'] }), TODAY));
t('事故報告書: 策の鍵の無い前の控えは今までどおり・策がまだ先なら策の札は出さない', dueText(acc({}), TODAY) === dueText(acc({ mDue: [], mRev: [] }), TODAY) && dueText(acc({ due: [], open: 0, mDue: ['2026-12-01'], mRev: ['2026-12-01'] }), TODAY) === '');
t('事故報告書: 策の日付の形が違えば全部出さない', [{ mDue: '2026-10-20' }, { mDue: ['2026/10/20'] }, { mRev: ['2026-02-30'] }, { mRev: [20261020] }, { mDue: Array(501).fill('2026-10-30') }, { mRev: {} }]
  .every((o) => dueText(acc(o), TODAY) === ''));
/* 見直す策（2026-12-18 本人指示）: mEff は管理者にだけ今日以前の判定の日の数を「見直す策n（うち今月m）」。鍵の無い前の控えは今までどおり・形が違えば全部出さない */
t('事故報告書: 見直す策は管理者にだけ足す（今月の分も添える）', dueText(acc({ due: [], open: 0, mEff: ['2026-09-01', '2026-10-01', '2026-10-24', '2026-10-25'] }), TODAY, 'admin') === '見直す策3（うち今月2）（10/24時点）'
  && dueText(acc({ due: [], open: 0, mEff: ['2026-10-01'] }), TODAY, 'office') === '' && dueText(acc({ due: [], open: 0, mEff: ['2026-10-01'] }), TODAY) === '',
  dueText(acc({ due: [], open: 0, mEff: ['2026-09-01', '2026-10-01', '2026-10-24', '2026-10-25'] }), TODAY, 'admin'));
t('事故報告書: 今月の分が無ければ「うち今月」を付けない・ほかの札の後ろに並べる', dueText(acc({ due: [], open: 0, mEff: ['2026-09-01'] }), TODAY, 'admin') === '見直す策1（10/24時点）'
  && dueText(acc({ mDue: ['2026-10-01'], mEff: ['2026-09-01'] }), TODAY, 'admin') === '期限切れ2・次はあと3日・期限を数えられない1・策の期限切れ1・見直す策1（10/24時点）');
t('事故報告書: 見直す策の鍵の無い前の控えは今までどおり・形が違えば全部出さない', dueText(acc({}), TODAY, 'admin') === dueText(acc({ mEff: [] }), TODAY, 'admin')
  && [{ mEff: '2026-10-01' }, { mEff: ['2026/10/01'] }, { mEff: ['2026-02-30'] }, { mEff: [20261001] }, { mEff: Array(501).fill('2026-10-01') }, { mEff: {} }].every((o) => dueText(acc(o), TODAY, 'admin') === ''));
/* 再発防止策（2026-12-07 本人指示）: mDue は今日より前を「策の期限切れ」、mRev は今日以前を「策の見直し」。鍵の無い前の控えは今までどおり */
t('事故報告書: 策の期限切れ（今日ちょうどは数えない）と策の見直し（今日を含む）を足す', dueText(acc({ due: [], open: 0, mDue: ['2026-10-23', '2026-10-24', '2026-11-01'], mRev: ['2026-10-24', '2026-10-25'] }), TODAY) === '策の期限切れ1・策の見直し1（10/24時点）',
  dueText(acc({ due: [], open: 0, mDue: ['2026-10-23', '2026-10-24', '2026-11-01'], mRev: ['2026-10-24', '2026-10-25'] }), TODAY));
t('事故報告書: 提出の期限の札の後ろに策の札を並べる', dueText(acc({ mDue: ['2026-10-01'], mRev: ['2026-10-01'] }), TODAY) === '期限切れ2・次はあと3日・期限を数えられない1・策の期限切れ1・策の見直し1（10/24時点）', dueText(acc({ mDue: ['2026-10-01'], mRev: ['2026-10-01'] }), TODAY));
t('事故報告書: 策の鍵の無い前の控えは今までどおり・策がまだ先なら策の札は出さない', dueText(acc({}), TODAY) === dueText(acc({ mDue: [], mRev: [] }), TODAY) && dueText(acc({ due: [], open: 0, mDue: ['2026-12-01'], mRev: ['2026-12-01'] }), TODAY) === '');
t('事故報告書: 策の日付の形が違えば全部出さない', [{ mDue: '2026-10-20' }, { mDue: ['2026/10/20'] }, { mRev: ['2026-02-30'] }, { mRev: [20261020] }, { mDue: Array(501).fill('2026-10-30') }, { mRev: {} }]
  .every((o) => dueText(acc(o), TODAY) === ''));
t('事故報告書: 数えた日が今日より先の控えは出さない', dueText(acc({ at: '2026-10-25' }), TODAY) === '');
t('事故報告書: 形が1つでも違えば出さない（印・並びでない・日付の形・実在しない日・501件・open の数）',
  [{ acc: 'true' }, { due: '2026-10-20' }, { due: ['2026/10/20'] }, { due: ['2026-02-30'] }, { due: [20261020] }, { due: Array(501).fill('2026-10-30') }, { open: 1.5 }, { open: '1' }, { open: -1 }, { open: undefined }, { v: 2 }]
    .every((o) => dueText(acc(o), TODAY) === '') && dueLegal(acc({}), TODAY) === '', '');
t('事故報告書: 500件ちょうどは読む', dueText(acc({ due: Array(500).fill('2026-10-30'), open: 0 }), TODAY) === '次はあと6日（10/24時点）');

/* 事故報告書の市への第1報（2026-12-13 本人指示・管理者の赤の札・「過ぎそう」は2日以内＝仮置き）。TODAY = 2026-10-24 */
{
  const c1 = (o) => acc(Object.assign({ due: ['2026-10-20', '2026-10-24', '2026-10-26', '2026-10-27', '2026-11-30'], open: 0, c1: ['2026-10-20', '2026-10-24', '2026-10-26', '2026-10-27'] }, o));
  t('市への第1報: 管理者には「期限切れa・あと2日以内b」（今日・2日後は2日以内・3日後は数えない）', dueLegal(c1({}), TODAY, 'admin') === '市への第1報 期限切れ1・あと2日以内2', dueLegal(c1({}), TODAY, 'admin'));
  t('市への第1報: 管理者でない・ログインしていない時は出さない', dueLegal(c1({}), TODAY, 'office') === '' && dueLegal(c1({}), TODAY, '') === '' && dueLegal(c1({}), TODAY) === '');
  t('市への第1報: 先の期限だけなら出さない・c1 の無い前の控えは出さない', dueLegal(c1({ c1: ['2026-11-30'] }), TODAY, 'admin') === '' && dueLegal(acc({}), TODAY, 'admin') === '');
  t('市への第1報: 形が違えば出さない（並びでない・日付の形・実在しない日・due より多い・501件・件数の札が出せない控え）',
    [{ c1: '2026-10-20' }, { c1: ['2026/10/20'] }, { c1: ['2026-02-30'] }, { c1: [20261020] }, { due: ['2026-10-20'], c1: ['2026-10-20', '2026-10-21'] },
      { due: Array(501).fill('2026-10-20'), c1: Array(501).fill('2026-10-20') }, { at: '2026-10-25' }, { open: -1 }]
      .every((o) => dueLegal(c1(o), TODAY, 'admin') === ''));
  /* 市への最終報告（2026-12-16 本人指示）: c2 の今日より前の日付を「市への最終報告 期限切れc」として同じ赤の札の後ろに足す */
  t('市への最終報告: 第1報の札の後ろに「・市への最終報告 期限切れc」（今日・先の日付は数えない）', dueLegal(c1({ c2: ['2026-10-01', '2026-10-23', '2026-10-24', '2026-12-01'] }), TODAY, 'admin') === '市への第1報 期限切れ1・あと2日以内2・市への最終報告 期限切れ2');
  t('市への最終報告: 第1報の札が無くても最終報告の期限切れだけで出す・0件なら出さない', dueLegal(c1({ c1: [], c2: ['2026-10-01'] }), TODAY, 'admin') === '市への最終報告 期限切れ1'
    && dueLegal(c1({ c1: [], c2: ['2026-11-01'] }), TODAY, 'admin') === '' && dueLegal(c1({ c1: [], c2: [] }), TODAY, 'admin') === '');
  t('市への最終報告: 管理者でない時は出さない', dueLegal(c1({ c2: ['2026-10-01'] }), TODAY, 'office') === '' && dueLegal(c1({ c2: ['2026-10-01'] }), TODAY, '') === '');
  t('市への最終報告: c2 の形が違えば c2 の分だけ出さない（第1報の札は残す）', [{ c2: '2026-10-01' }, { c2: ['2026/10/01'] }, { c2: ['2026-02-30'] }, { c2: [20261001] }, { c2: Array(501).fill('2026-10-01') }]
    .every((o) => dueLegal(c1(o), TODAY, 'admin') === '市への第1報 期限切れ1・あと2日以内2'));
  t('市への最終報告: c1 の無い前の控えは今までどおり出さない', dueLegal(acc({ c2: ['2026-10-01'] }), TODAY, 'admin') === '');
  t('市への第1報: 件数の札（ふつうの札）の文は今までどおり（c1 は数えない）', dueText(c1({}), TODAY, 'admin') === dueText(acc({ due: ['2026-10-20', '2026-10-24', '2026-10-26', '2026-10-27', '2026-11-30'], open: 0 }), TODAY, 'admin'));
}

/* 受診連絡の7日以内の受診と、注意の表の見直し（2026-12-09 本人指示・文は仮置き）。TODAY = 2026-10-24 */
const hv2 = (o) => JSON.stringify(Object.assign({ v: 1, at: '2026-10-24', hv: true, wait: 0 }, o));
t('受診連絡: 今日から7日後までの予定を「7日以内の受診n」と数える（過ぎた日・8日後は数えない）',
  dueText(hv2({ next: ['2026-10-23', '2026-10-24', '2026-10-28', '2026-10-31', '2026-11-01'] }), TODAY) === '7日以内の受診3（10/24時点）',
  dueText(hv2({ next: ['2026-10-23', '2026-10-24', '2026-10-28', '2026-10-31', '2026-11-01'] }), TODAY));
t('受診連絡: 結果まだの後ろに並べる', dueText(hv2({ wait: 2, next: ['2026-10-25'] }), TODAY) === '結果まだ2・7日以内の受診1（10/24時点）');
t('受診連絡: 前の日に数えた控えも今日の日付で数え直す', dueText(hv2({ at: '2026-10-20', next: ['2026-10-21', '2026-10-30'] }), TODAY) === '7日以内の受診1（10/20時点）');
t('受診連絡: next の無い前の控えは今までどおり・7日以内が0件なら出さない',
  dueText(hv({}), TODAY) === '結果まだ2（10/24時点）' && dueText(hv2({ next: ['2026-11-15'] }), TODAY) === '' && dueText(hv2({ next: [] }), TODAY) === '');
t('受診連絡: next・tbl の形が違えば全部出さない', [{ next: '2026-10-25' }, { next: ['2026/10/25'] }, { next: ['2026-02-30'] }, { next: [20261025] }, { next: Array(501).fill('2026-10-25') }, { tbl: '2026/06/01' }, { tbl: 1 }, { tbl: '2026-02-30' }]
  .every((o) => dueText(hv2(Object.assign({ wait: 2 }, o)), TODAY) === ''));
t('受診連絡: tbl は件数の札に出さない（管理者でも）', dueText(hv2({ wait: 1, tbl: '' }), TODAY, 'admin') === '結果まだ1（10/24時点）');
t('注意の表: 薬剤師の確かめがまだなら管理者にだけ赤の札', dueLegal(hv2({ tbl: '' }), TODAY, 'admin') === '注意の表：薬剤師の確かめがまだ'
  && ['office', 'field', '', null, undefined].every((r) => dueLegal(hv2({ tbl: '' }), TODAY, r) === ''));
/* 2026-10-24 から数えて 180日前 = 2026-04-27、181日前 = 2026-04-26 */
t('注意の表: 確かめた日から180日ちょうどは出さず、181日目から出す', dueLegal(hv2({ tbl: '2026-04-27' }), TODAY, 'admin') === ''
  && dueLegal(hv2({ tbl: '2026-04-26' }), TODAY, 'admin') === '注意の表：確かめてから181日', dueLegal(hv2({ tbl: '2026-04-26' }), TODAY, 'admin'));
t('注意の表: 確かめた日が今日より先（時計のずれ）なら出さない', dueLegal(hv2({ tbl: '2027-12-01' }), TODAY, 'admin') === '');
t('注意の表: 日付の無い前の控え・数えた日が今日より先・形が違う控えは出さない',
  dueLegal(hv({}), TODAY, 'admin') === '' && dueLegal(hv2({ at: '2026-10-25', tbl: '' }), TODAY, 'admin') === ''
  && dueLegal(hv2({ tbl: '', next: ['x'] }), TODAY, 'admin') === '' && dueLegal(hv2({ tbl: '', wait: -1 }), TODAY, 'admin') === '');

/* 定着面談（2026-12-12 本人指示・採用管理）: follow は面談の期日の並び。今日より前＝期限を過ぎた・今日から14日後まで＝期限が近い */
const fu = (follow, extra) => J(Object.assign({ v: 1, at: TODAY, overdue: 0, warn: 0, none: 0, expire: [] }, extra || {}, { follow }));
t('定着面談: 期限を過ぎた・期限が近い（14日以内）を数える', dueText(fu(['2026-10-01', '2026-10-23', '2026-10-24', '2026-11-07', '2026-11-08']), TODAY) === '定着面談 期限を過ぎた2・期限が近い2（10/24時点）',
  dueText(fu(['2026-10-01', '2026-10-23', '2026-10-24', '2026-11-07', '2026-11-08']), TODAY));
t('定着面談: 15日より先だけなら出さない・空も出さない', dueText(fu(['2026-11-08']), TODAY) === '' && dueText(fu([]), TODAY) === '');
t('定着面談: 保管期限切れの後ろに並べる', dueText(fu(['2026-10-20'], { expire: ['2026-10-01'] }), TODAY) === '保管期限切れ1・定着面談 期限を過ぎた1（10/24時点）');
t('定着面談: 前の日に数えた控えも今日の日付で数え直す', dueText(J({ v: 1, at: '2026-10-20', overdue: 0, warn: 0, none: 0, follow: ['2026-10-22'] }), TODAY) === '定着面談 期限を過ぎた1（10/20時点）');
t('定着面談: 鍵の無い前の控えは今までどおり', dueText(J({ v: 1, at: TODAY, overdue: 0, warn: 0, none: 0, expire: ['2026-10-01'] }), TODAY) === '保管期限切れ1（10/24時点）');
t('定着面談: 形が違えば全部出さない', ['2026-10-01', ['2026/10/01'], ['2026-02-30'], [20261001], Array(501).fill('2026-10-01'), [null]]
  .every((f) => dueText(fu(f, { expire: ['2026-10-01'] }), TODAY) === ''));
t('定着面談: 札に氏名を出さない（日付だけを数える）', !/様|さん/.test(dueText(fu(['2026-10-01']), TODAY)));

console.log('\n— 消耗品管理の入金の予定日（2026-12-13 本人指示）—');
const sp = (o) => JSON.stringify(Object.assign({ v: 1, at: '2026-10-24', sup: true, due: ['2026-10-20', '2026-10-23', '2026-10-24', '2026-11-30'] }, o));
t('消耗品: 今日より前の予定日の数を「入金の予定日を過ぎたn」（当日は数えない）', dueText(sp({}), TODAY, 'office') === '入金の予定日を過ぎた2（10/24時点）', dueText(sp({}), TODAY, 'office'));
t('消耗品: 管理者にも出す', dueText(sp({}), TODAY, 'admin') === '入金の予定日を過ぎた2（10/24時点）');
t('消耗品: 現場のアカウント・ログインしていない・役割がまだ分からない時は出さない', ['field', '', undefined, null].every((r) => dueText(sp({}), TODAY, r) === ''));
t('消耗品: 前に数えた控えでも今日の日付で数える', dueText(sp({ at: '2026-10-01' }), '2026-12-01', 'office') === '入金の予定日を過ぎた4（10/1時点）', dueText(sp({ at: '2026-10-01' }), '2026-12-01', 'office'));
t('消耗品: 0件・形が違う・数えた日が先は出さない', dueText(sp({ due: ['2026-11-01'] }), TODAY, 'office') === '' && dueText(sp({ due: ['2026-13-01'] }), TODAY, 'office') === ''
  && dueText(sp({ due: 'x' }), TODAY, 'office') === '' && dueText(sp({ sup: 1 }), TODAY, 'office') === '' && dueText(sp({ at: '2026-10-25' }), TODAY, 'office') === ''
  && dueText(sp({ due: new Array(501).fill('2026-10-01') }), TODAY, 'office') === '');
t('消耗品: 札に氏名・額を出さない', !/様|円/.test(dueText(sp({}), TODAY, 'office')));
{
  const tiles = JSON.parse(INDEX.slice(INDEX.indexOf('<script type="application/json" id="menuDef">') + '<script type="application/json" id="menuDef">'.length, INDEX.indexOf('</script>', INDEX.indexOf('id="menuDef"'))));
  const flat = []; (function walk(o) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.href) flat.push(o); Object.keys(o).forEach((k) => walk(o[k])); } })(tiles);
  t('消耗品管理のタイルが sup_menu_due を読む', flat.some((x) => x.href === 'supplies.html' && x.due === 'sup_menu_due'));
}
const SUPH = fs.readFileSync(path.join(ROOT, 'supplies.html'), 'utf8');
t('消耗品管理が書く控えは sup-pay-calc.js の menuDue（日付と数えた日だけ）・現場端末では書かない',
  /var PAY_MENU_KEY = 'sup_menu_due';/.test(SUPH) && /function payMenuWrite\(due\) \{\n  if \(isFieldDevice\(\)\) return;/.test(SUPH) && /PCALC\(\)\.menuDue\(due, SPL\(\)\.today\(\)\)/.test(SUPH));

console.log('\n— 職員マスタの介護福祉士の割合（2026-12-31 本人指示）—');
{
  const KY = require('../../svc-kyoka-calc.js');
  const st = (o) => JSON.stringify(Object.assign({ v: 2, stf: true, day: '2026-10-24', pct: 53.4, line: 50, gap: 3.4, side: 'over', near: true }, o));
  t('介護福祉士の割合: 管理者に、線の上と下の文を出す', dueText(st({}), TODAY, 'admin') === '介護福祉士の割合 50%の線を上回るのは3.4ポイントだけ' && dueText(st({ side: 'under', gap: 2 }), TODAY, 'admin') === '介護福祉士の割合 50%の線を2ポイント下回っています', dueText(st({}), TODAY, 'admin'));
  t('介護福祉士の割合: 線ちょうど（差0）の文', dueText(st({ pct: 70, line: 70, gap: 0 }), TODAY, 'admin') === '介護福祉士の割合 70%の線ちょうど', dueText(st({ pct: 70, line: 70, gap: 0 }), TODAY, 'admin'));
  t('介護福祉士の割合: 事務所・現場・役割がまだ分からない時は出さない', ['office', 'field', '', undefined, null].every((r) => dueText(st({}), TODAY, r) === ''));
  t('介護福祉士の割合: 45日までは出し、46日で消える・数えた日が先なら出さない', dueText(st({}), '2026-12-08', 'admin') !== '' && dueText(st({}), '2026-12-09', 'admin') === '' && dueText(st({}), '2026-10-23', 'admin') === '');
  const cases = [{}, { near: false }, { near: 1 }, { line: 70, gap: 0 }, { line: 40, gap: 5 }, { line: 60 }, { gap: -1 }, { gap: '3' }, { gap: null }, { stf: 1 }, { v: 1 }, { v: 1, admin: true }, { v: 3 }, { side: 'under' }, { side: 'under', line: 40, gap: 20 }, { side: '' }, { side: undefined }, { day: '2026-02-30' }, { day: 20261024 }, { day: '2026-11-01' }, { day: '2026-09-01' }];
  t('介護福祉士の割合: 職員マスタの部品（svc-kyoka-calc.js の badgeText）と同じ答え', cases.every((c) => dueText(st(c), TODAY, 'admin') === KY.badgeText(JSON.parse(st(c)), TODAY)), cases.map((c) => [dueText(st(c), TODAY, 'admin'), KY.badgeText(JSON.parse(st(c)), TODAY)]));
  t('介護福祉士の割合: 赤の札（法定の期限切れ）にはしない', ['admin', 'office'].every((r) => !dueLegal(st({}), TODAY, r)));
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
