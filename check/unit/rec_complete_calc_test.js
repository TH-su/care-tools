/* 入居者マスタ：記録の完成度の決まり（rec-complete-calc.js・2026-12-17 本人指示）
   実行: node check/unit/rec_complete_calc_test.js
   守ること:
     1. 既定の項目は 認定期間・主治医・服薬の一覧・家族の連絡の順番・顔写真の同意・重要事項の説明の日 の6つ（この並び）
     2. 施設情報の recordComplete で項目を足し引きできる（items で選ぶ・extra で getBulk の欄から足す・知らない値・崩れた値は飛ばす）
     3. 読めない欄（undefined）・同意の記録を読めない時は「確かめられない」で、欠けにも分母にも入れない
     4. 自立の方の認定期間は当たらない（分母に入れない）
     5. メニューの札の控えは人数と日付だけ（氏名・番号を入れない）で、全員を判定できた時だけ作る
     6. 札の文は「記録の欠けn人（m/d時点）」。0人・崩れた控え・今日より後・30日より前は出さない
     7. 担当（2026-12-18）: 既定の担当・施設情報の owners・extra の owner・崩れた担当は既定。入居の時の項目（admission）
     8. 共通 DB へ送る組（pairsOf）は番号・項目・担当・ok/miss だけ（氏名を入れない）。判定できない方がいれば作らない
     9. 平均と欠け0の割合（statsOf）・月ごとの表（monthView）の前の月との差・崩れた行は飛ばす
    10. 札の控えは v:1 の形のまま担当ごとの数（今月）を足し（前の版のメニューも読める）、札の文に「今月埋めた 事務所f/t」を足す。月が違えば足さない・0人でも今月の担当の数があれば出す
   ★氏名・番号は全て架空。 */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'rec-complete-calc.js'));

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
const keys = (items) => items.map((x) => x.key).join(',');

/* 架空の1人（全部埋まっている） */
function full(id, o) {
  return Object.assign({ id: id, name: '見本 ' + id, careLevel: '要介護2', careCertStart: '2026-04-01', careCertEnd: '2027-03-31',
    hospital: '見本クリニック', doctor: '見本 医師', medsRegular: '見本薬A 1錠 朝食後',
    family: [{ name: '見本 家族', relation: '長女', contactOrder: '1' }], disclosureDate: '2026-04-01', bloodType: 'A' }, o || {});
}
const CONSENT = { 901: { agreed: true }, 902: { agreed: false }, 903: null };   /* 903 は問い合わせたが記録の無い方 */

console.log('1. 既定の項目');
const D = C.itemsOf(null);
t('既定は6項目・決まった並び', keys(D) === 'cert,doctor,meds,famOrder,photoConsent,disclosure', keys(D));
t('名前', D.map((x) => x.label).join('・') === '認定期間・主治医・服薬の一覧・家族の連絡の順番・顔写真の同意・重要事項の説明の日', D);
t('崩れた塊（配列・文字・items が配列でない）は既定', ['x', [], { items: 'cert' }, { items: null }].every((s) => keys(C.itemsOf(s)) === keys(D)));

console.log('2. 施設情報で足し引き');
let I = C.itemsOf({ items: ['meds', 'cert', 'nazo', 'cert', 3], extra: [{ field: 'bloodType', label: '血液型' }, { field: 'name', label: '氏名' },
  { field: 'phone', label: '' }, { field: 'phone', label: 'あ'.repeat(21) }, { field: 'bloodType', label: '二重' }, null, { field: 'pharmacy' }] });
t('items で選んだ順・知らない名前と重なりは飛ばす', keys(I) === 'meds,cert,x:bloodType', keys(I));
t('extra は決まった欄だけ（氏名は入れない）・名前の無い・長すぎる名前は飛ばす', I[2].label === '血液型' && I[2].field === 'bloodType', I);
t('items が空なら決まった項目は無し（extra だけ）', keys(C.itemsOf({ items: [], extra: [{ field: 'bloodType', label: '血液型' }] })) === 'x:bloodType');
t('extra は10件まで', C.itemsOf({ items: [], extra: C.FIELDS.slice(0, 15).map((f) => ({ field: f, label: f })) }).length === 10);

t('貼る前の確かめ: 正しい塊は崩れなし', C.checkSection({ items: ['cert'], extra: [{ field: 'bloodType', label: '血液型' }] }).length === 0);
t('貼る前の確かめ: 崩れの場所を出し、値は出さない', (() => { const b = C.checkSection({ items: ['zz', 'cert', 'cert'], extra: [{ field: 'name', label: 'ひみつ' }, 3] }); return b.length === 4 && !JSON.stringify(b).includes('ひみつ') && !JSON.stringify(b).includes('zz'); })());
t('貼る前の確かめ: 塊でない', C.checkSection([]).length === 1 && C.checkSection(null).length === 1);

console.log('3. 1人の判定');
let r = C.ofResident(D, full(901), { consent: CONSENT });
t('全部埋まっていれば 6/6・100%', r.done === 6 && r.total === 6 && r.pct === 100 && !r.miss.length, r);
r = C.ofResident(D, full(902, { careCertEnd: '', hospital: '', doctor: '', medsRegular: ' ', family: [{ name: '見本 家族', contactOrder: '2' }], disclosureDate: '' }), { consent: CONSENT });
t('欠けを数える（同意なしの記録は記録あり＝埋まっている）', r.done === 1 && r.total === 6 && r.pct === 16 &&
  r.miss.join('・') === '認定期間・主治医・服薬の一覧・家族の連絡の順番・重要事項の説明の日', r);
r = C.ofResident(D, full(903), { consent: CONSENT });
t('同意の記録の無い方は欠け', r.miss.join() === '顔写真の同意', r);
t('同意をまだ問い合わせていない方（鍵が無い）は確かめられない', C.ofResident(D, full(904), { consent: CONSENT }).marks.photoConsent === 'unk');
t('保存データが壊れた方は全部確かめられない（欠けにしない）', (function () { const x = C.ofResident(D, Object.assign(full(901), { broken: true }), { consent: CONSENT }); return x.total === 0 && x.unk.length === 6; })());
r = C.ofResident(D, full(901), { consent: null });
t('同意の記録を読めない時は確かめられない（分母に入れない）', r.total === 5 && r.done === 5 && r.pct === 100 && r.unk.join() === '顔写真の同意', r);
const old = full(901); delete old.disclosureDate;
r = C.ofResident(D, old, { consent: CONSENT });
t('受け口が返さない欄（undefined＝古い受け口）は確かめられない', r.total === 5 && r.unk.join() === '重要事項の説明の日' && !r.miss.length, r);
r = C.ofResident(D, full(901, { careLevel: '自立', careCertStart: '', careCertEnd: '' }), { consent: CONSENT });
t('自立の方の認定期間は当たらない', r.total === 5 && r.marks.cert === 'na' && !r.miss.length, r);
t('説明の日は日付の形だけ（2026-02-30・文字は欠け）', ['2026-02-30', '令和8年4月1日', 'x'].every((v) => C.ofResident(D, full(901, { disclosureDate: v }), { consent: CONSENT }).marks.disclosure === 'miss'));
t('家族の連絡の順番: 1番に氏名がある時だけ埋まっている', C.ofResident(D, full(901, { family: [{ name: '', contactOrder: '1' }] }), { consent: CONSENT }).marks.famOrder === 'miss' &&
  C.ofResident(D, full(901, { family: [] }), { consent: CONSENT }).marks.famOrder === 'miss' &&
  C.ofResident(D, full(901, { familyBad: true }), { consent: CONSENT }).marks.famOrder === 'unk');
t('主治医は医療機関か医師のどちらかがあれば埋まっている', C.ofResident(D, full(901, { hospital: '' }), { consent: CONSENT }).marks.doctor === 'ok');
t('名簿だけの写し（getBulk の前）は全部確かめられない', C.ofResident(D, { id: 9, name: '見本', careLevel: '要介護1' }, { consent: null }).total === 0);
t('extra の欄も同じ決まり', C.ofResident(I, full(901, { bloodType: '' }), {}).marks['x:bloodType'] === 'miss');

console.log('4. 全員の集計');
const rows = [full(901), full(902, { medsRegular: '' }), full(903, { disclosureDate: '' })];
let S = C.summarize(D, rows, { consent: CONSENT });
const per = {}; S.perItem.forEach((p) => { per[p.key] = p.miss; });
t('欠けのある方の数', S.lacking === 2 && S.n === 3 && S.judged === 3, S);
t('項目ごとの欠けの数', per.meds === 1 && per.photoConsent === 1 && per.disclosure === 1 && per.cert === 0, per);

console.log('5. メニューの札の控え');
const due = C.dueRecord(S, '2026-12-17');
t('人数と日付だけ', JSON.stringify(due) === '{"v":1,"at":"2026-12-17","rc":true,"n":2}', due);
t('控えに氏名・番号が無い', !/見本|90[123]/.test(JSON.stringify(due)));
t('判定できない方（getBulk に無い方）がいれば作らない', C.dueRecord(C.summarize(D, rows.concat([{ id: 9, name: '見本' }]), { consent: CONSENT }), '2026-12-17') === null);
t('確かめられない項目が1つでもあれば作らない（古い受け口・同意を読めない）', C.dueRecord(C.summarize(D, rows, { consent: null }), '2026-12-17') === null && C.dueRecord(C.summarize(D, [old], { consent: CONSENT }), '2026-12-17') === null);
t('在籍0人・日付の崩れは作らない', C.dueRecord(C.summarize(D, [], {}), '2026-12-17') === null && C.dueRecord(S, '12/17') === null);

console.log('6. 札の文');
t('文', C.badgeText(JSON.stringify(due), '2026-12-20') === '記録の欠け2人（12/17時点）', C.badgeText(JSON.stringify(due), '2026-12-20'));
t('年が違えば年を付ける', C.badgeText({ v: 1, at: '2026-12-31', rc: true, n: 1 }, '2027-01-02') === '記録の欠け1人（2026/12/31時点）');
t('0人・崩れた控え・今日より後・30日より前は出さない', ['{"v":1,"at":"2026-12-17","rc":true,"n":0}', '{x', '{"v":3,"at":"2026-12-17","rc":true,"n":1}',
  '{"v":1,"at":"2026-12-18","rc":true,"n":1}', '{"v":1,"at":"2026-11-01","rc":true,"n":1}', '{"v":1,"at":"2026-12-17","n":1}', '{"v":1,"at":"2026-12-17","rc":true,"n":1.5}', null]
  .every((x) => C.badgeText(x, '2026-12-17') === ''));

/* ── 7. 担当と入居の時の項目（2026-12-18）── */
{
  const it = C.itemsOf(null);
  t('既定の担当', it.map((x) => x.key + ':' + x.owner).join(',') === 'cert:office,doctor:nurse,meds:nurse,famOrder:office,photoConsent:office,disclosure:admin', it.map((x) => x.owner));
  t('既定は決まった項目が全部入居の時', it.every((x) => x.admit === true));
  const it2 = C.itemsOf({ owners: { cert: 'admin', meds: 'field', 'x:bloodType': 'nurse' }, admission: ['famOrder'], extra: [{ field: 'bloodType', label: '血液型' }, { field: 'pharmacy', label: '薬局', owner: 'nurse' }] });
  const o = Object.fromEntries(it2.map((x) => [x.key, x.owner]));
  t('owners で担当を変える・崩れた担当は既定', o.cert === 'admin' && o.meds === 'nurse' && o['x:bloodType'] === 'nurse' && o['x:pharmacy'] === 'nurse', o);
  t('admission で入居の時の項目を選ぶ・足した項目は入れない', it2.filter((x) => x.admit).map((x) => x.key).join(',') === 'famOrder');
  t('入居申込・調整に渡す項目（担当の名前つき）', JSON.stringify(C.admissionItems({ admission: ['disclosure', 'cert'] })) ===
    JSON.stringify([{ key: 'cert', label: '認定期間', owner: 'office', ownerLabel: '事務所' }, { key: 'disclosure', label: '重要事項の説明の日', owner: 'admin', ownerLabel: '管理者' }]));
  const bad = C.checkSection({ owners: { cert: 'boss', nope: 'office', 'x:zzz': 'office' }, admission: ['cert', 'cert', 'x:bloodType'], extra: [{ field: 'bloodType', label: '血液型', owner: 'x' }] });
  t('貼る前の確かめが担当・入居の時の崩れを止める（値は出さない）', bad.length === 6 && !JSON.stringify(bad).includes('boss'), bad);
  t('正しい担当・入居の時は止めない', C.checkSection({ owners: { cert: 'nurse', 'x:bloodType': 'admin' }, admission: [], extra: [{ field: 'bloodType', label: '血液型', owner: 'office' }] }).length === 0);
}
/* ── 8・9. 送る組と月の数 ── */
{
  const items = C.itemsOf({ items: ['cert', 'meds'] });
  const rows = [
    { id: 701, name: '見本 甲', careLevel: '要介護1', careCertStart: '2026-01-01', careCertEnd: '2027-01-01', medsRegular: '見本薬' },
    { id: 702, name: '見本 乙', careLevel: '要介護1', careCertStart: '', careCertEnd: '', medsRegular: '' },
    { id: 703, name: '見本 丙', careLevel: '自立', careCertStart: '', careCertEnd: '', medsRegular: '見本薬' }
  ];
  const sum = C.summarize(items, rows, {});
  const pr = C.pairsOf(items, sum);
  t('送る組（当たらない項目は送らない）', JSON.stringify(pr) === JSON.stringify([
    { id: '701', k: 'cert', r: 'office', s: 'ok' }, { id: '701', k: 'meds', r: 'nurse', s: 'ok' },
    { id: '702', k: 'cert', r: 'office', s: 'miss' }, { id: '702', k: 'meds', r: 'nurse', s: 'miss' },
    { id: '703', k: 'meds', r: 'nurse', s: 'ok' }]), pr);
  t('送る組に氏名を入れない', !JSON.stringify(pr).includes('見本'));
  t('平均・欠け0の割合', JSON.stringify(C.statsOf(sum)) === JSON.stringify({ avg: 66.7, zero: 66.7, n: 3 }), C.statsOf(sum));
  const sumU = C.summarize(items, rows.concat([{ id: 704, careLevel: '要介護1' }]), {});
  t('判定できない方がいれば送らない', C.pairsOf(items, sumU) === null && C.statsOf(sumU) === null);
  t('番号の形が合わない方がいれば送らない', C.pairsOf(items, C.summarize(items, [Object.assign({}, rows[0], { id: 'a b' })], {})) === null);
  const R = (a, b, c) => ({ office: { t: a, f: 0 }, nurse: { t: b, f: 1 }, admin: { t: c, f: 0 } });
  const mv = C.monthView({ ok: true, ym: '2026-12', months: [
    { ym: '2026-10', avg: 70, zero: 40, n: 10, roles: R(1, 1, 0) },
    { ym: '2026-12', avg: 82.5, zero: 50, n: 10, roles: R(2, 3, 1) },
    { ym: '2026-11', avg: 80, zero: 55.5, n: 10, roles: R(0, 2, 0) },
    { ym: '2026-09', avg: 'x', zero: 1, n: 1, roles: R(0, 0, 0) },
    { ym: '2026-08', avg: 1, zero: 1, n: 1, roles: { office: { t: 1, f: 2 } } }] });
  t('月ごとの表（新しい月が先・崩れた行は飛ばす）', mv.map((r) => r.ym).join(',') === '2026-12,2026-11,2026-10' && mv[0].cur && !mv[1].cur && mv[0].label === '2026年12月', mv);
  t('前の月との差', mv[0].dAvg === 2.5 && mv[0].dZero === -5.5 && mv[2].dAvg === null && C.diffText(mv[0].dAvg) === '+2.5' && C.diffText(mv[0].dZero) === '-5.5' && C.diffText(0) === '±0' && C.diffText(null) === '—');
  t('前の月が無い月（間が空いた）は比べない', C.monthView({ ok: true, ym: '2026-12', months: [{ ym: '2026-12', avg: 1, zero: 1, n: 1, roles: R(0, 1, 0) }, { ym: '2026-10', avg: 1, zero: 1, n: 1, roles: R(0, 1, 0) }] })[0].dAvg === null);
  t('崩れた答えは null', C.monthView(null) === null && C.monthView({ ok: false }) === null && C.monthView({ ok: true }) === null);
  t('年をまたぐ前の月', C.prevYm('2027-01') === '2026-12' && C.prevYm('x') === '');
}
/* ── 10. 札の控えの担当の数（v:1 の形のまま足す・反証レビュー 2026-12-18） ── */
{
  const sum = { n: 3, judged: 3, lacking: 2, people: [] };
  const roles = { office: { t: 5, f: 2 }, nurse: { t: 3, f: 1 }, admin: { t: 0, f: 0 } };
  const d2 = C.dueRecord(sum, '2026-12-18', roles, '2026-12');
  t('控えは数と月だけ（v:1 の形に ym・roles を足す）', JSON.stringify(d2) === JSON.stringify({ v: 1, at: '2026-12-18', rc: true, n: 2, ym: '2026-12', roles: { office: [5, 2], nurse: [3, 1], admin: [0, 0] } }), d2);
  t('担当の数が崩れていれば足さない（人数と日付だけ）', JSON.stringify(C.dueRecord(sum, '2026-12-18', { office: { t: 1, f: 2 } }, '2026-12')) === '{"v":1,"at":"2026-12-18","rc":true,"n":2}' && JSON.stringify(C.dueRecord(sum, '2026-12-18', null, '')) === '{"v":1,"at":"2026-12-18","rc":true,"n":2}');
  const d0 = C.dueRecord({ n: 3, judged: 3, lacking: 0, people: [] }, '2026-12-18', roles, '2026-12');
  t('全部埋め終えた0人の月も、今月の担当の数は出す', C.badgeText(d0, '2026-12-20') === '記録の欠け0人（12/18時点）・今月埋めた 事務所2/5・看護職1/3', C.badgeText(d0, '2026-12-20'));
  t('0人で月が変わった・担当の数が無い時は出さない', C.badgeText(d0, '2027-01-02') === '' && C.badgeText({ v: 1, at: '2026-12-18', rc: true, n: 0 }, '2026-12-20') === '');
  /* 公開の前から開いている前の版のメニュー（2026-12-17 の部品）も、新しい控えで人数の札を出せる */
  let old = null;
  try { const src = require('child_process').execSync('git show 8d06945:rec-complete-calc.js', { cwd: path.join(__dirname, '..', '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); const m = { exports: {} }; new Function('module', 'exports', src)(m, m.exports); old = m.exports; } catch (e) { old = null; }
  if (old) t('前の版の部品が新しい控えを読める', old.badgeText(JSON.stringify(d2), '2026-12-20') === '記録の欠け2人（12/18時点）', old.badgeText(JSON.stringify(d2), '2026-12-20'));
  else console.log('  （前の版の部品を git から読めない環境なので、前の版との見比べは飛ばした）');
  t('札の文に今月の担当の数（埋める数のある担当だけ）', C.badgeText(d2, '2026-12-20') === '記録の欠け2人（12/18時点）・今月埋めた 事務所2/5・看護職1/3', C.badgeText(d2, '2026-12-20'));
  t('月が変わったら担当の数は出さない', C.badgeText(d2, '2027-01-02') === '記録の欠け2人（2026/12/18時点）');
  t('崩れた担当の数は人数だけ', C.badgeText(Object.assign({}, d2, { roles: { office: [1, 2] } }), '2026-12-20') === '記録の欠け2人（12/18時点）');
}

console.log('\n結果: ' + pass + ' 件合格 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
