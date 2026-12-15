/* 薬の見守り（表は med-watch-table.js・純関数は med-watch-calc.js・2026-12-15 本人指示）の表と純関数の試験
   実行: node check/unit/med_watch_calc_test.js
   守ること:
     1. 見る点の表: 見る点は決まった6語だけ・どのまとまりにも元と作った日・表を変えたら版を上げる（表の中身と版の組）
     2. 薬の種類から見る点を決める（名前の所だけで見る・用法や注記の語に当てない・当たらない時は6つ全部）
     3. 事務所の画面が付け直す行の選び方（まだ・前の版・違う点だけ）
     4. 帯の答えの形を確かめる（1つでも違えば出さない）・帯と申し送りの候補の文・看護職の札の文
     5. 表の確かめ（注意の表と同じ読み方）
   ★データはすべて架空の行（一般の薬の名前だけ・入居者の処方ではない）。出力に console を使わない。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
global.window = global;
const MW = require(path.join(ROOT, 'med-watch-calc.js'));
const AL = require(path.join(ROOT, 'hv-med-alert.js'));

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }

group('1. 見る点の表');
{
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  t('見る点は決まった6語・この順（共通 DB の med_watch_classify と同じ）', JSON.stringify(MW.POINTS) === JSON.stringify(['ふらつき', '眠気', '食欲', '便通', '血圧', '転倒']));
  Object.keys(MW.GROUPS).forEach((id) => {
    const g = MW.GROUPS[id], s = g.src || {};
    t(id + ' は見る点が決まった語だけで1つ以上・名前が1つ以上・元と作った日を持つ',
      Array.isArray(g.points) && g.points.length >= 1 && g.points.every((p) => MW.POINTS.includes(p)) &&
      Array.isArray(g.names) && g.names.length >= 1 && g.names.every((n) => typeof n === 'string' && n.length >= 2) &&
      s.kind === 'facility' && String(s.ref || '').length >= 4 && /^\d{4}-\d{2}-\d{2}$/.test(s.checked || '') && s.checked <= today, { id, s });
  });
  t('版の形（YYYY-MM-DD か .n）', /^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$/.test(MW.VERSION));
  t('確かめた記録をコードに書かない（正本は共通 DB）', MW.REVIEW.checked === '' && MW.REVIEW.by === '');
}

group('表の中身と版の組');
{
  /* 表（GROUPS・ALL_WHEN_UNKNOWN）を変えたのに版（VERSION）を上げ忘れると、前の表への確かめが新しい表に効き続け、
     付けた見る点も付け直されない。表を変えたらこの試験が赤くなる。
     直す順番: med-watch-table.js の VERSION を上げる（読む3画面の ?v= も上げる） → 下の PIN の版と指紋を直す（版だけ直して指紋を戻さない） */
  const PIN = { version: '2026-12-15', hash: '6a9aaa9f0d8cd59d' };
  const crypto = require('crypto');
  const h = crypto.createHash('sha256').update(JSON.stringify({ GROUPS: MW.GROUPS, ALL: MW.ALL_WHEN_UNKNOWN })).digest('hex').slice(0, 16);
  t('★表の中身の指紋と版が組のまま（表を変えたら VERSION を上げ、この試験の PIN を直す）', MW.VERSION === PIN.version && h === PIN.hash, { version: MW.VERSION, hash: h });
}

group('2. 薬の種類から見る点');
{
  const c = (add, del, chg) => MW.classify({ add: add || [], del: del || [], chg: chg || [] });
  let r = c(['ゾルピデム酒石酸塩錠5mg 1錠 寝る前']);
  t('睡眠薬の追加 → ふらつき・眠気・転倒', r.points.join() === 'ふらつき,眠気,転倒' && r.groups.join() === 'hypno' && !r.all, r);
  r = c([], ['アムロジピン錠5mg 1錠 朝食後']);
  t('血圧の薬の中止 → ふらつき・血圧・転倒', r.points.join() === 'ふらつき,血圧,転倒', r);
  r = c([], [], [{ from: 'マグミット錠330mg 3錠', to: 'マグミット錠330mg 2錠' }]);
  t('便の薬の量の変更 → 食欲・便通', r.points.join() === '食欲,便通', r);
  r = c(['ロキソニン錠60mg 3錠 毎食後', 'リリカOD錠25mg 2錠 朝夕食後']);
  t('2つの種類は合わせて決まった順', r.points.join() === 'ふらつき,眠気,食欲,便通,転倒' && r.groups.join() === 'antiepi,nsaid', r);
  r = c(['見本A錠5mg 1錠 朝食後']);
  t('表に無い薬だけの時は6つ全部（all）', r.all === true && r.points.join() === MW.POINTS.join() && r.unknown.length === 1, r);
  r = c(['見本A錠5mg 1錠 朝食後', 'ベルソムラ錠15mg 1錠 寝る前']);
  t('★表に無い薬が1行でも混じれば6つ全部（入居者の安全を先にする・2026-12-15 の審査）', r.points.join() === MW.POINTS.join() && r.all === true && r.unknown.length === 1 && r.groups.length === 1, r);
  r = c([], ['見本C錠 1錠'], [{ from: 'アムロジピン錠5mg 1錠', to: 'アムロジピン錠2.5mg 1錠' }]);
  t('★中止の行が表に無い薬でも6つ全部', r.all === true && r.points.length === 6, r);
  r = c(['アムロジピン錠5mg 1錠', '※ 朝の分を減らす']);
  t('※ の注記は表に無い行に数えない（当たった点だけ）', r.points.join() === 'ふらつき,血圧,転倒' && !r.all, r);
  r = c(['見本B錠 1錠 ※ロキソニン併用中のため', 'レバミピド錠100mg（ロキソニン服用時） 3錠']);
  t('注記・括弧書きの語には当てない（名前の所だけ）', r.all === true, r);
  r = c(['2. ｱﾑﾛｼﾞﾋﾟﾝ錠5mg 1錠']);
  t('行の頭の番号を外し、半角かなも同じに見る', r.points.join() === 'ふらつき,血圧,転倒', r);
  r = MW.classify(null);
  t('崩れた変更でも止まらない（6つ全部）', r.all === true);
  r = c(['※ 臨時の注記']);
  t('※ で始まる注記の行は薬にしない', r.unknown.length === 0 && r.all === true, r);
  ['ワーファリン錠1mg 1錠', '2. ロキソニン錠60mg', '【朝】アムロジピン錠5mg', '・マイスリー錠5mg 寝る前', '※注記'].forEach((l) => {
    t('名前の切り出しは注意の表と同じ: ' + l, MW.nameOf(l) === AL.nameOf(l), [MW.nameOf(l), AL.nameOf(l)]);
  });
}

group('3. 付け直す行の選び方');
{
  const ch = { add: ['アムロジピン錠5mg 1錠'], del: [], chg: [] };
  const rows = [
    { id: 1, changes: ch, points: null, version: null },
    { id: 2, changes: ch, points: ['ふらつき', '血圧', '転倒'], version: MW.VERSION },
    { id: 3, changes: ch, points: ['ふらつき', '血圧', '転倒'], version: '2020-01-01' },
    { id: 4, changes: ch, points: ['転倒'], version: MW.VERSION },
    { id: 'x', changes: ch }, null, { id: 5 }
  ];
  const n = MW.needClassify(rows);
  t('まだ・前の版・違う点だけを選ぶ（同じ版・同じ点・崩れた行は選ばない）', n.map((x) => x.id).join() === '1,3,4', n);
  t('付ける値は今の表の点と版', n[0].points.join() === 'ふらつき,血圧,転倒' && n[0].version === MW.VERSION);
  t('崩れた答えでも止まらない', MW.needClassify(null).length === 0 && MW.needClassify('x').length === 0);
  const dated = [
    { id: 11, on: '2026-12-06', changes: ch, points: null },   // 今日−9日（帯の7日目の窓の終わり）
    { id: 12, on: '2026-12-05', changes: ch, points: null },   // 今日−10日（帯にはもう出ない）
    { id: 13, on: '2026-12-15', changes: ch, points: null },
    { id: 14, changes: ch, points: null },                     // 確定した日が無い
    { id: 15, on: '2025-12-31', changes: ch, points: null }
  ];
  t('★today を渡すと、確定した日が今日−9日以降の行だけを選ぶ', MW.needClassify(dated, '2026-12-15').map((x) => x.id).join() === '11,13', MW.needClassify(dated, '2026-12-15'));
  t('月と年をまたいでも数える（1/3 の−9日は 12/25）', MW.needClassify([{ id: 21, on: '2025-12-25', changes: ch }, { id: 22, on: '2025-12-24', changes: ch }], '2026-01-03').map((x) => x.id).join() === '21');
  t('today が無い・崩れている時は日で切らない', MW.needClassify(dated).length === 5 && MW.needClassify(dated, '12/15').length === 5);
}

group('4. 帯・申し送りの候補・看護職の札');
{
  const row = { id: 7, rid: 'T9', name: '見本 甲', room: '101', day: 3, on: '2026-12-13', kinds: ['add', 'chg'], points: ['転倒', 'ふらつき'], result: null };
  const ok = { ok: true, ver: 1, today: '2026-12-15', rows: [row, Object.assign({}, row, { id: 8, day: 7, points: null, result: 'concern' })] };
  const d = MW.dueRows(ok);
  t('答えを読む（見る点は決まった順・null は6つ全部）', d && d.rows.length === 2 && d.rows[0].points.join() === 'ふらつき,転倒' && !d.rows[0].all &&
    d.rows[1].all === true && d.rows[1].points.length === 6 && d.rows[1].result === 'concern', d);
  const bad = (patch) => MW.dueRows(Object.assign({}, ok, patch));
  t('形が違えば出さない（ok・ver・today・rows）', bad({ ok: false }) === null && bad({ ver: 2 }) === null && bad({ today: '12/15' }) === null && bad({ rows: {} }) === null);
  t('行の形が1つでも違えば出さない', MW.dueRows(Object.assign({}, ok, { rows: [Object.assign({}, row, { day: 5 })] })) === null &&
    MW.dueRows(Object.assign({}, ok, { rows: [Object.assign({}, row, { result: 'x' })] })) === null &&
    MW.dueRows(Object.assign({}, ok, { rows: [Object.assign({}, row, { id: '7' })] })) === null &&
    MW.dueRows(Object.assign({}, ok, { rows: [Object.assign({}, row, { name: null })] })) === null);
  t('知らない見る点の語は外す', MW.dueRows(Object.assign({}, ok, { rows: [Object.assign({}, row, { points: ['めまい', '転倒'] })] })).rows[0].points.join() === '転倒');
  t('帯の見出し: 姓・種類・確定した日・何日目', MW.headText('見本', d.rows[0]) === '見本　薬の追加・量・飲み方の変更（12/13）から3日目', MW.headText('見本', d.rows[0]));
  t('見る点の文は結果だけ（6つ全部の時は後ろに「（6つ全部）」）', MW.pointsText(d.rows[0]) === '見る点：ふらつき・転倒' &&
    MW.pointsText(d.rows[1]) === '見る点：ふらつき・眠気・食欲・便通・血圧・転倒（6つ全部）' && !/表で決める/.test(MW.pointsText(d.rows[1])) &&
    MW.pointsText({ points: MW.POINTS.slice(), all: false }) === '見る点：ふらつき・眠気・食欲・便通・血圧・転倒（6つ全部）');
  t('★申し送りの候補の文: 居室・姓・何日目・見る点・様子を書き足す所', MW.handoffText('見本', d.rows[1]) ===
    '101 見本さん：薬の追加・量・飲み方の変更（12/13）から7日目の見守りで、気になることがありました。見る点：ふらつき・眠気・食欲・便通・血圧・転倒（6つ全部）。様子：', MW.handoffText('見本', d.rows[1]));
  t('★候補の文に同じ姓の番号（(1)(2)）は入れない', MW.handoffText('見本(2)', d.rows[0]).indexOf('101 見本さん：') === 0 && MW.handoffText('見本（1）', d.rows[0]).indexOf('101 見本さん：') === 0);
  t('居室が空なら居室を入れない', MW.handoffText('見本', Object.assign({}, d.rows[0], { room: '' })).indexOf('見本さん：') === 0);
  t('候補の文に薬の名前は入らない（答えに無い）', !/錠/.test(MW.handoffText('見本', d.rows[0])));
  t('看護職の札', MW.countText({ ok: true, ver: 1, today: '2026-12-15', concern: 2 }) === '見守りで気になる2件' &&
    MW.countText({ ok: true, ver: 1, today: '2026-12-15', concern: 0 }) === '' && MW.countText({ ok: false, error: 'denied' }) === '' &&
    MW.countText({ ok: true, ver: 1, today: '2026-12-15', concern: -1 }) === '' && MW.countText(null) === '');
}

group('5. 表の確かめ');
{
  t('記録が無い時は確かめがまだ', MW.reviewBase(null) === '' && /薬剤師の確かめはまだです/.test(MW.reviewLine(null)));
  const rec = { version: MW.VERSION, checked: '2026-12-15', by: '薬剤師' };
  t('今の版の記録はその日', MW.reviewBase(rec) === '2026-12-15' && MW.reviewLine(rec) === '見る点の表：版 ' + MW.VERSION + '・確かめた日 2026-12-15・確かめた人 薬剤師');
  t('前の版の記録だけの時は「表が新しくなりました」', MW.reviewBase(Object.assign({}, rec, { version: '2020-01-01' })) === '' &&
    /表が新しくなりました/.test(MW.reviewLine(Object.assign({}, rec, { version: '2020-01-01' }))));
  t('役割が薬剤師・管理薬剤師でない記録は使わない', MW.reviewBase(Object.assign({}, rec, { by: '医師' })) === '');
  const rows = MW.tableRows();
  t('表の全体を1行ずつ（当たらない時の行を含む）', rows.length === Object.keys(MW.GROUPS).length + 1 && rows.every((r) => r.what && r.points && r.names && /^元：/.test(r.src)));
}

say('\n合計: ' + pass + ' 通過 / ' + fail + ' 失敗');
process.exit(fail ? 1 : 0);
