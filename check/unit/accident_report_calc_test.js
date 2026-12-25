/* 事故報告書の純関数（accident-report-calc.js）の試験（2026-11-28 新設・本人指示）
   実行: node check/unit/accident_report_calc_test.js
   守ること: 入居者マスタの値の読み方（性別・要介護度・自立度・日付）・年齢（発生日の時点・手で直した年齢は残す）・
            選択肢の押し方（複数・1つ・もう一度押すと外れる・外すと括弧の中を空に）・事業所の連動・入居者マスタから入れる欄・
            保存の形（決まった8つの鍵・空の日付は null・番号は数）・保存前の確かめ・続報の写し方・未記入の数・別紙の判定・
            紙の材料（欄・文言・丸・日付の別々の枠・赤字2か所・水色・エスケープ・固有名詞を持たない）
   ★データはすべて架空（入居者「架空 花子」・施設は見本の施設情報）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'accident-report-calc.js'));
const FAC = JSON.parse(fs.readFileSync(path.join(ROOT, 'facility-profile.sample.json'), 'utf8'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }

group('1. 入居者マスタの値の読み方');
t('性別（入居者マスタは 女・男）', C.normGender('女') === 'f' && C.normGender('男') === 'm' && C.normGender(' 男性 ') === 'm' && C.normGender('') === '' && C.normGender('不明') === '');
t('要介護度（全角の数字・空白も読む・当たらなければ空）', C.normCareLevel('要介護４') === '要介護4' && C.normCareLevel('要支援 2') === '要支援2' && C.normCareLevel('自立') === '自立'
  && C.normCareLevel('事業対象者') === '' && C.normCareLevel('要介護6') === '' && C.normCareLevel(null) === '');
t('自立度は入居者マスタと同じ読み方（IIIa→Ⅲa・ii b→Ⅱb・Ⅳ・M）', C.normDementia('IIIa') === 'IIIa' && C.normDementia('ii b') === 'IIb' && C.normDementia('Ⅳ') === 'IV' && C.normDementia('M') === 'M' && C.normDementia('I') === 'I');
t('自立度の「自立」・読めない値は空（推測で埋めない）', C.normDementia('自立') === '' && C.normDementia('III c') === '' && C.normDementia('軽度') === '' && C.normDementia('') === '');
t('bfNormRank は入居者マスタ（resident-master.js）の写しと同じ答え', (function () {
  const src = require('../master-page.cjs').masterJs();   /* 部品をつないだ1本（2026-12-12 に分けた） */
  const m = /function bfNormRank\(s\)\{[\s\S]*?\n\}/.exec(src);
  if (!m) return false;
  const vm = require('vm'); const ctx = { BF_DEMENTIA_RANKS: ['', '自立', 'Ⅰ', 'Ⅱa', 'Ⅱb', 'Ⅲa', 'Ⅲb', 'Ⅳ', 'M'], BF_RANK_ALIAS: { 'I': 'Ⅰ', 'II': 'Ⅱ', 'III': 'Ⅲ', 'IV': 'Ⅳ', 'Ⅰ': 'Ⅰ', 'Ⅱ': 'Ⅱ', 'Ⅲ': 'Ⅲ', 'Ⅳ': 'Ⅳ' },
    bfStr: (v) => String(v == null ? '' : v).trim() };
  vm.createContext(ctx); vm.runInContext(m[0] + ';this.f=bfNormRank;', ctx);
  return ['', '自立', 'IIIa', 'iib', 'Ⅳ', 'M', 'IIa ', 'x', 'II c', 'Ⅲ b'].every((v) => ctx.f(v) === C.bfNormRank(v));
})());
t('日付（2026/2/3・時刻つき・全角・存在しない日）', C.normDate('2026/2/3') === '2026-02-03' && C.normDate('2023-04-01T00:00:00') === '2023-04-01'
  && C.normDate('２０２３-０４-０１') === '2023-04-01' && C.normDate('2026-02-30') === '' && C.normDate('') === '');

group('2. 年齢');
t('その日の満年齢（誕生日の前日・当日）', C.ageAt('1938-07-20', '2026-07-19') === '87' && C.ageAt('1938-07-20', '2026-07-20') === '88' && C.ageAt('', '2026-07-20') === '' && C.ageAt('2027-01-01', '2026-01-01') === '');
t('発生日を変えると自動の年齢は数え直す', C.ageAfterDateChange('88', '1938-07-20', '', '2026-07-01', '2026-11-28') === '87');
t('手で直した年齢は発生日を変えても残す', C.ageAfterDateChange('90', '1938-07-20', '2026-08-01', '2026-07-01', '2026-11-28') === '90');
t('空の年齢は数えて入れる・生年月日が無ければ空のまま', C.ageAfterDateChange('', '1938-07-20', '', '2026-07-01', '2026-11-28') === '87' && C.ageAfterDateChange('', '', '', '2026-07-01', '2026-11-28') === '');
t('日本時間の今日', C.todayJST(new Date('2026-11-27T15:30:00Z')) === '2026-11-28');

group('3. 選択肢');
let d = C.blankData();
d = C.toggle(d, 'place', 'toilet'); d = C.toggle(d, 'place', 'room1');
t('複数: 足すと並びは様式の順', d.place.join() === 'room1,toilet');
d = C.toggle(d, 'place', 'toilet');
t('複数: もう一度押すと外れる', d.place.join() === 'room1');
d = C.toggle(d, 'gender', 'm'); d = C.toggle(d, 'gender', 'f');
t('1つ: 別のを押すと入れ替わる', d.gender === 'f');
d = C.toggle(d, 'gender', 'f');
t('1つ: もう一度押すと外れる', d.gender === '');
d = C.toggle(d, 'kind', 'other'); d.kindOther = '見本の種別'; d = C.toggle(d, 'kind', 'other');
t('「その他」を外すと括弧の中を空にする', d.kindOther === '' && d.kind.length === 0);
d = C.toggle(d, 'diag', 'fracture'); d.fracturePart = '見本の部位'; d = C.toggle(d, 'diag', 'cut');
t('ほかを押しても選んでいる「骨折」の部位は残す', d.fracturePart === '見本の部位' && d.diag.join() === 'cut,fracture');
d = C.toggle(d, 'addressKind', 'other'); d.addressOther = '見本の住所'; d = C.toggle(d, 'addressKind', 'office');
t('1つの組で「その他」から別の物へ移ると括弧の中を空にする', d.addressKind === 'office' && d.addressOther === '');
t('知らない組・知らない選択肢は何もしない', JSON.stringify(C.toggle(d, 'nope', 'x')) === JSON.stringify(C.normData(d)) && JSON.stringify(C.toggle(d, 'place', 'nope')) === JSON.stringify(C.normData(d)));
d = C.toggle(C.blankData(), 'severity', 'death'); d.deathDate = '2026-02-12'; d = C.toggle(d, 'severity', 'death');
t('「死亡」を外すと死亡年月日を空にする', d.deathDate === '' && d.severity.length === 0);
t('引数を書き換えない', (function () { const a = C.blankData(); C.toggle(a, 'place', 'hall'); return a.place.length === 0; })());
t('様式の注記どおりの組（複数）と1つの組', ['severity', 'offices', 'serviceKinds', 'place', 'kind', 'consult', 'diag', 'familyRel', 'agencies'].every((g) => C.OPTS[g].multi === true)
  && ['gender', 'addressKind', 'careLevel', 'dementia'].every((g) => C.OPTS[g].multi === false));

group('4. 事業所の連動・入居者マスタから入れる');
const F = C.facOf(FAC);
let e = C.blankData();
let prev = e.offices.slice(); e = C.toggle(e, 'offices', '訪問'); e = C.linkOffices(e, prev, F);
t('訪問を選ぶ → サービス種別に訪問・事業所番号と所在地は訪問のもの', e.serviceKinds.join() === 'visit' && e.officeNo === FAC.offices[1].officeNo && e.officeNo !== '' && e.officeAddress === '見本県見本市見本町1-2-3');
prev = e.offices.slice(); e = C.toggle(e, 'offices', '通所'); e = C.linkOffices(e, prev, F);
t('通所も足す → 種別に通所・番号は2つ選ぶと空（1つの時だけ自動）', e.serviceKinds.join() === 'visit,day' && e.officeNo === '');
e.officeNo = '手で直した番号';
prev = e.offices.slice(); e = C.toggle(e, 'offices', '通所'); e = C.linkOffices(e, prev, F);
t('手で直した事業所番号は事業所を選び直しても残す・外した事業所の種別は外す', e.officeNo === '手で直した番号' && e.serviceKinds.join() === 'visit');
const REC = { id: 'K001', name: '架空 花子', gender: '女', birthDate: '1938-07-20', admissionDate: '2023/4/1', insurer: '', careLevel: '要介護４', dementia: 'IIIa' };
const r1 = C.fromResident(C.blankData(), REC, FAC, '2026-11-28');
t('3 対象者が入る（氏名・年齢・性別・開始日・保険者は空なら市区町村・住所・要介護度・自立度）', r1.data.name === '架空 花子' && r1.data.age === '88' && r1.data.gender === 'f'
  && r1.data.serviceStart === '2023-04-01' && r1.data.insurer === '見本市' && r1.data.addressKind === 'office' && r1.data.careLevel === '要介護4' && r1.data.dementia === 'IIIa', r1.data);
t('2 事業所が入る（施設・入所・所在地・法人名・施設の事業所番号）', r1.data.offices.join() === '施設' && r1.data.serviceKinds.join() === 'in' && r1.data.officeAddress === '見本県見本市見本町1-2-3' && r1.data.corpName === '見本福祉会' && r1.data.officeNo === '');
t('入れた欄の一覧: 入居者マスタから（「入居者マスタから」の印）と施設情報から（「施設情報から」の印）を分ける', ['name', 'age', 'gender', 'serviceStart', 'addressKind', 'careLevel', 'dementia'].every((k) => r1.auto.indexOf(k) >= 0)
  && ['insurer', 'offices', 'serviceKinds', 'corpName', 'officeAddress'].every((k) => r1.autoFac.indexOf(k) >= 0) && r1.auto.indexOf('corpName') < 0 && r1.autoFac.indexOf('name') < 0, [r1.auto, r1.autoFac]);
t('保険者が入居者マスタにある時は入居者マスタの印', (function () { const x = C.fromResident(C.blankData(), Object.assign({}, REC, { insurer: '見本町' }), FAC, '2026-11-28'); return x.data.insurer === '見本町' && x.auto.indexOf('insurer') >= 0 && x.autoFac.indexOf('insurer') < 0; })());
t('入れ直しで住所が事業所所在地に替わる時は「その他」の住所を空にする', (function () { const x = C.fromResident(Object.assign(C.blankData(), { addressKind: 'other', addressOther: '見本の住所' }), REC, FAC, '2026-11-28'); return x.data.addressKind === 'office' && x.data.addressOther === ''; })());
t('施設の事業所が無い事業者では入所に丸を付けない（事業所が2つ以上なら選ばない）', (function () {
  const fac2 = JSON.parse(JSON.stringify(FAC)); fac2.offices = fac2.offices.filter((o) => o.kind !== '施設');
  const x = C.fromResident(C.blankData(), REC, fac2, '2026-11-28');
  return x.data.offices.length === 0 && x.data.serviceKinds.length === 0;
})());
t('事業所が1つだけの事業者はその1つ（通所だけ → 通所・番号・所在地）', (function () {
  const fac3 = JSON.parse(JSON.stringify(FAC)); fac3.offices = fac3.offices.filter((o) => o.kind === '通所');
  const x = C.fromResident(C.blankData(), REC, fac3, '2026-11-28');
  return x.data.offices.join() === '通所' && x.data.serviceKinds.join() === 'day' && x.data.officeNo === fac3.offices[0].officeNo && x.data.officeAddress === fac3.offices[0].address;
})());
const r2 = C.fromResident(Object.assign(C.blankData(), { occurDate: '2026-07-01' }), REC, FAC, '2026-11-28');
t('発生日が入っていれば発生日の時点の年齢', r2.data.age === '87');
const r3 = C.fromResident(C.blankData(), { name: '架空 次郎', careLevel: '事業対象者', dementia: '自立' }, FAC, '2026-11-28');
t('入居者マスタに無い・当たらない値は入れない（空のまま・印も付けない）', r3.data.careLevel === '' && r3.data.dementia === '' && r3.data.gender === '' && r3.auto.indexOf('careLevel') < 0 && r3.auto.indexOf('dementia') < 0);

group('5. 保存の形・確かめ・続報');
const rep = C.blankReport({ id: 'K001', name: '架空 花子' }, '2026-11-28');
rep.data = r2.data;
const body = C.toSave(rep, FAC);
t('保存の本文は決まった8つの鍵（新規は id なし）', Object.keys(body).sort().join() === C.SAVE_KEYS.slice().sort().join(), Object.keys(body));
t('発生日を occurred_on へ・空の日付は null・第1報の番号は null', body.occurred_on === '2026-07-01' && body.prev_id === null && body.report_no === null && body.report_kind === 'first');
t('保存の時に事業所の正式名を写す（施設・訪問・通所の順）', body.data.officeNames.join('|') === '有料老人ホーム 見本ホーム|訪問介護 見本ヘルパー|デイサービス 見本の里');
t('data の鍵は KEYS だけ', Object.keys(body.data).every((k) => C.KEYS.indexOf(k) >= 0) && Object.keys(body.data).length === C.KEYS.length);
const nth = Object.assign({}, rep, { id: 'x', rev: 3, report_kind: 'nth', report_no: '3' });
const b2 = C.toSave(nth);
t('更新は id つき・第n報の番号は数', b2.id === 'x' && b2.report_no === 3 && b2.report_kind === 'nth');
t('確かめ: 入居者なし・番号の範囲・日付の形・時刻の範囲・年齢の形', C.checkReport(Object.assign({}, rep, { resident_id: '' })).length === 1
  && C.checkReport(Object.assign({}, rep, { report_kind: 'nth', report_no: '1' })).length === 1
  && C.checkReport(Object.assign({}, rep, { data: Object.assign({}, rep.data, { occurDate: '2026-13-01', occurHour: '24', occurMin: '60', age: 'x' }) })).length === 4
  && C.checkReport(rep).length === 0);
t('確かめ: 字数の上限・全体の大きさ（60000 字）', C.checkReport(Object.assign({}, rep, { data: Object.assign({}, rep.data, { name: 'x'.repeat(61) }) })).length === 1
  && C.checkReport(Object.assign({}, rep, { data: Object.assign({}, rep.data, { detail: 'x'.repeat(4000), response: 'x'.repeat(4000), status: 'x'.repeat(4000), cause: 'x'.repeat(6000), prevention: 'x'.repeat(6000),
    special: 'x'.repeat(2000), treatment: 'x'.repeat(2000), followup: 'x'.repeat(2000), note: 'x'.repeat(3000) }) })).length === 0);
t('保存されている data の知らない鍵・知らない選択肢・型の違う値は持たない', (function () {
  const n = C.normData({ zzz: 1, place: ['room1', 'nope'], gender: 'x', name: { a: 1 }, detail: 12 });
  return !('zzz' in n) && n.place.join() === 'room1' && n.gender === '' && n.name === '' && n.detail === '12';
})());
const row = { id: 'r1', rev: 2, resident_id: 'K001', resident_name: '架空 花子', report_kind: 'first', report_no: null, submit_date: '2026-02-16', prev_id: null, occurred_on: '2026-02-12', data: r1.data };
const f2 = C.followUp(row, 'nth', '2026-11-28');
t('写して第2報: 中身を写し、区分・番号・提出日・元の番号だけを変える', f2.id === null && f2.report_kind === 'nth' && f2.report_no === '2' && f2.prev_id === 'r1' && f2.submit_date === '2026-11-28' && f2.data.name === '架空 花子' && f2.data !== row.data);
t('第3報から写すと第4報・最終報告は番号なし', C.followUp(Object.assign({}, row, { report_kind: 'nth', report_no: 3 }), 'nth', '').report_no === '4' && C.followUp(row, 'final', '').report_no === '' && C.followUp(row, 'final', '').report_kind === 'final');
t('区分の名前', C.kindLabel('first') === '第1報' && C.kindLabel('nth', 3) === '第3報' && C.kindLabel('final') === '最終報告');
t('保存済みの事業所の正式名の写しは、施設情報が読めない時も読める時も残す（保存し直しで上書きしない）', (function () {
  const kept = Object.assign({}, rep, { data: Object.assign({}, rep.data, { officeNames: ['旧い見本の施設', '', ''] }) });
  return C.toSave(kept, {}).data.officeNames[0] === '旧い見本の施設' && C.toSave(kept, null).data.officeNames[0] === '旧い見本の施設' && C.toSave(kept, FAC).data.officeNames[0] === '旧い見本の施設';
})());
t('並び: 発生日の新しい順 → 更新の新しい順', C.sortReports([{ id: 'a', occurred_on: '2026-01-01', updated_at: '1' }, { id: 'b', occurred_on: '2026-02-01', updated_at: '1' }, { id: 'c', occurred_on: '2026-01-01', updated_at: '2' }]).map((x) => x.id).join() === 'b,c,a');
t('変更の有無は保存の形で比べる（写した正式名は比べない）', C.sameReport(rep, JSON.parse(JSON.stringify(rep))) && !C.sameReport(rep, Object.assign({}, rep, { submit_date: '' })));
/* 反証レビュー 2026-12-06: 「この報告を市へ出した」の印 sent（既定 false・真の時だけ true・続報では false に戻す・紙・未記入の数には出さない） */
t('印 sent は既定 false・normData は真偽の true の時だけ true', C.blankData().sent === false && C.blankReport({ id: 'K001' }, '2026-11-28').data.sent === false
  && C.normData({ sent: true }).sent === true && C.normData({ sent: 'true' }).sent === false && C.normData({ sent: 1 }).sent === false && C.normData({}).sent === false && C.KEYS.indexOf('sent') >= 0);
t('続報（第n報・最終報告）を写す時は sent を false に戻す', (function () {
  const sentRow = Object.assign({}, row, { data: Object.assign({}, row.data, { sent: true }) });
  return C.fromRow(sentRow).data.sent === true && C.followUp(sentRow, 'nth', '2026-11-28').data.sent === false && C.followUp(sentRow, 'final', '2026-11-28').data.sent === false;
})());
t('sent の違いは「変更あり」・保存の本文の data に入る', (function () {
  const on = JSON.parse(JSON.stringify(rep)); on.data.sent = true;
  return !C.sameReport(rep, on) && C.toSave(on, FAC).data.sent === true && C.toSave(rep, FAC).data.sent === false && C.sameReport(on, JSON.parse(JSON.stringify(on)));
})());
t('sent は紙と未記入の数を変えない', (function () {
  const d0 = JSON.parse(JSON.stringify(rep.data)), d1 = Object.assign({}, d0, { sent: true });
  const m = (d) => C.paperHtml({ data: d, kind: 'first', no: '', submit: '2026-02-16', fac: FAC, over: {} });
  return m(d0) === m(d1) && JSON.stringify(C.missing(d0)) === JSON.stringify(C.missing(d1));
})());

group('6. 未記入の数');
const m0 = C.missing(C.blankData());
t('空の報告の未記入（1〜8・9 は数えない）', m0[1] === 1 && m0[2] === 5 && m0[3] === 8 && m0[4] === 5 && m0[5] === 2 && m0[6] === 4 && m0[7] === 1 && m0[8] === 1 && m0[9] === 0, m0);
const m1 = C.missing(Object.assign(C.blankData(), { severity: ['death', 'other'], consult: ['ambulance'], diag: ['fracture'] }));
t('死亡を選べば死亡年月日・その他なら括弧の中・救急搬送なら医療機関と診断名・骨折なら部位も数える', m1[1] === 2 && m1[5] === 1 + 2 + 1, m1);
t('入居者マスタから入れた後は 3 対象者の未記入が 0', C.missing(r1.data)[3] === 0);

group('7. 別紙');
t('別紙に出すのは最小でも収まらなかった欄（様式の順・空の欄は出さない）', (function () {
  const it = C.sheetItems(Object.assign(C.blankData(), { cause: '原因', detail: '詳細', note: '' }), ['cause', 'detail', 'note']);
  return it.map((x) => x.key).join() === 'detail,cause' && it[0].label === '発生時状況、事故内容の詳細' && it[0].text === '詳細';
})());
t('文字の大きさの段階（最小 2.0mm まで・最小より小さい基準はそのまま）', C.fitSteps(3).join() === '3,2.8,2.6,2.4,2.2,2' && C.fitSteps(1.9).join() === '1.9');

group('8. 紙の材料');
const pd = Object.assign(C.blankData(), r1.data, { place: ['room1'], kind: ['fall'], familyRel: ['child'], detail: '<b>見本</b>\n二行目', familyDate: '2026-02-12', occurDate: '2026-02-12', occurHour: '6', occurMin: '30' });
const html = C.paperHtml({ data: pd, kind: 'first', no: '', submit: '2026-02-16', fac: FAC, over: {} });
t('A4 縦の2ページ（別紙なし）', (html.match(/class="ar-page"/g) || []).length === 2 && html.indexOf('ar-sheet2') < 0);
t('題は施設情報の市区町村', html.indexOf('事故報告書　（事業者→見本市）') >= 0);
t('市区町村が空なら（事業者→　　）', C.paperHtml({ data: pd, fac: Object.assign({}, FAC, { municipality: '' }) }).indexOf('（事業者→　　）') >= 0);
t('赤字の注記2か所（文の中の「（電話での第一報を除く）」と報告区分の下）', (html.match(/class="ar-red"/g) || []).length === 2 && html.indexOf('<span class="ar-red">（電話での第一報を除く）</span>') >= 0 && html.indexOf('<span class="ar-red">※電話での第一報を除く</span>') >= 0);
const LABELS = ['事故状況の程度', '死亡に至った場合<br>死亡年月日', '法人名', '事業所（施設）名', '事業所番号', 'サービス種別', '所在地', '氏名・年齢・性別', 'サービス提供開始日', '保険者', '住所', '身体状況',
  '要介護度', '認知症高齢者<br>日常生活自立度', '発生日時', '分頃（24時間表記）', '発生場所', '事故の種別', '発生時状況、事故内容の詳細', 'その他<br>特記すべき事項', '発生時の対応', '受診方法', '受診先', '医療機関名',
  '連絡先（電話番号）', '診断名', '診断内容', '検査、処置等の概要', '利用者の状況', '家族等への報告', '報告した家族等の<br>続柄', '報告年月日', '連絡した関係機関<br>(連絡した場合のみ)',
  '本人、家族、関係先等<br>への追加対応予定', '7 事故の原因分析<br>（本人要因、職員要因、環境要因の分析）', '8 再発防止策<br>（手順変更、環境変更、その他の対応、<br>再発防止策の評価時期および結果等）', '9 その他<br>特記すべき事項', '（できるだけ具体的に記載すること）',
  '※選択肢については該当する項目をチェックし、該当する項目が複数ある場合は全て選択すること'];
const missLab = LABELS.filter((l) => html.indexOf(l) < 0);
t('様式の欄の名前と注記が全部ある', missLab.length === 0, missLab);
t('「（できるだけ具体的に記載すること）」は7と8の2か所', (html.match(/（できるだけ具体的に記載すること）/g) || []).length === 2);
const allOpts = C.GROUPS.filter((g) => g !== 'offices').every((g) => C.OPTS[g].opts.every((o) => html.indexOf('data-g="' + g + '" data-id="' + o.id + '"') >= 0));
t('選択肢は全部、紙の上で押せる印（data-g・data-id）を持つ', allOpts);
t('選んだ物だけに丸（性別 女性・転倒・子、・入所・要介護4・Ⅲa・第1報）', /class="ar-o ar-on" data-g="gender" data-id="f"/.test(html) && /class="ar-o" data-g="gender" data-id="m"/.test(html)
  && /class="ar-o ar-on" data-g="kind" data-id="fall"/.test(html) && /class="ar-o ar-on ar-tight" data-g="familyRel" data-id="child"/.test(html) && /class="ar-o ar-on" data-g="serviceKinds" data-id="in"/.test(html)
  && /class="ar-o ar-on ar-pill" data-g="careLevel" data-id="要介護4"/.test(html) && /class="ar-o ar-on" data-g="dementia" data-id="IIIa"/.test(html) && /class="ar-o ar-on" data-g="report" data-id="first"/.test(html));
t('紙の選択肢の文言は様式のまま（Ⅰ〜Ⅳ・子、・受診(外来･往診)、）', html.indexOf('>Ⅲa<') >= 0 && html.indexOf('>子、<') >= 0 && html.indexOf('受診(外来･往診)、<br>自施設で応急処置') >= 0 && html.indexOf('医療処置関連（チューブ抜去等）') >= 0);
t('日付は別々の枠（西暦・年・月・日と値）', (html.match(/>西暦</g) || []).length === 4 && html.indexOf('>2026<') >= 0 && html.indexOf('>12<') >= 0 && html.indexOf('>30<') >= 0);
t('提出日の行', html.indexOf('提出日：西暦 2026 年 2 月 16 日') >= 0);
t('事業所の正式名（1つ目の後は空き、2つ目以降は・）と、選んだ施設に丸', /見本ホーム<\/span><span class="ar-gap"><\/span><span class="ar-o" data-g="offices" data-id="訪問"[^>]*>訪問介護 見本ヘルパー<\/span><span class="ar-dot">・<\/span><span class="ar-o" data-g="offices" data-id="通所"/.test(html)
  && /class="ar-o ar-on" data-g="offices" data-id="施設"/.test(html));
t('保存した時の正式名があればそれを刷る（施設情報が変わっても過去の紙は変わらない）', C.paperHtml({ data: Object.assign({}, pd, { officeNames: ['旧い見本の施設', '', ''] }), fac: FAC }).indexOf('旧い見本の施設') >= 0);
t('値は全部エスケープ（< を文字のまま）・改行は文字のまま（紙は pre-wrap で保つ）', html.indexOf('&lt;b&gt;見本&lt;/b&gt;\n二行目') >= 0 && html.indexOf('<b>見本</b>') < 0);
t('水色の枠の印（bl）がある', (html.match(/class="ar-c ar-bl/g) || []).length > 30);
t('別紙へ回した欄は「別紙のとおり」・別紙のページに欄の名前と全文', (function () {
  const h2 = C.paperHtml({ data: Object.assign({}, pd, { cause: '長い見本の原因' }), kind: 'first', fac: FAC, over: { cause: true } });
  return h2.indexOf('別紙のとおり') >= 0 && h2.indexOf('ar-sheet2') >= 0 && h2.indexOf('<div class="ar-s-l">事故の原因分析</div><div class="ar-s-t">長い見本の原因</div>') >= 0 && h2.indexOf('対象者：架空 花子') >= 0;
})());
t('第n報の番号は下線の所に入る', C.paperHtml({ data: pd, kind: 'nth', no: '3', fac: FAC }).indexOf('第<span class="ar-u">3</span>報') >= 0);
t('紙の寸法: 表の幅 177mm・1ページ目は余白 10mm の A4（高さ 276mm）に収まる', C.COLS[C.COLS.length - 1] === 1770 && C.TABLE_TOP1 + C.ROWS1.reduce((a, b) => a + b, 0) <= C.PAGE_H && C.ROWS2.reduce((a, b) => a + b, 0) <= C.PAGE_H);
t('紙の型の名前は全部 ar- で始まる（入力画面の .row などの汎用の型が紙に当たらない）', (function () {
  const bad = []; for (const m of html.matchAll(/class="([^"]*)"/g)) m[1].split(/\s+/).filter(Boolean).forEach((c) => { if (!/^ar-/.test(c)) bad.push(c); });
  return bad.length === 0;
})(), [...new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter((c) => c && !/^ar-/.test(c)))]);
t('括弧の中の欄は、紙の欄の名前（data-fit）を持ち、閉じ括弧が欄の後ろにある（別紙へ回せる）', ['severityOther', 'placeOther', 'kindOther', 'consultOther', 'fracturePart', 'diagOther', 'familyOther', 'addressOther', 'agencyCity', 'agencyPolice', 'agencyOther']
  .every((k) => new RegExp('data-fit="' + k + '"[^>]*>[^<]*</div><span class="ar-p ar-cl"').test(html)));
t('事業所（施設）名の行が入らない時は別紙へ（名前を並べ、選んだ物に（選択））', (function () {
  const h3 = C.paperHtml({ data: pd, kind: 'first', fac: FAC, over: { offices: true } });
  return h3.indexOf('<div class="ar-s-l">事業所（施設）名</div><div class="ar-s-t">有料老人ホーム 見本ホーム（選択）\n訪問介護 見本ヘルパー\nデイサービス 見本の里</div>') >= 0 && /data-fit="offices"[^>]*>別紙のとおり/.test(h3);
})());
t('丸の形: 罫線・隣が近い選択肢（要介護度・施設敷地内の建物外・子の配偶者）は角の丸い長円の印、「子、」は小さな丸の印', (function () {
  const h4 = C.paperHtml({ data: Object.assign({}, pd, { place: ['yard'], familyRel: ['child', 'childSpouse'] }), fac: FAC });
  return /class="ar-o ar-on ar-pill" data-g="place" data-id="yard"/.test(h4) && /class="ar-o ar-on ar-pill ar-near" data-g="familyRel" data-id="childSpouse"/.test(h4)
    && /class="ar-o ar-on ar-tight" data-g="familyRel" data-id="child"/.test(h4) && C.OPTS.careLevel.opts.every((o) => new RegExp('class="ar-o[^"]*ar-pill[^"]*" data-g="careLevel" data-id="' + o.id + '"').test(h4));
})());
t('紙に zoom・transform を書かない', !/zoom|transform/.test(html));
t('計算の部品に施設の固有名詞・電話の形を書かない（見本の施設情報から読む）', (function () {
  const src = fs.readFileSync(path.join(ROOT, 'accident-report-calc.js'), 'utf8');
  return !/\d{2,4}-\d{2,4}-\d{4}/.test(src) && !/株式会社|有限会社|社会福祉法人/.test(src);
})());

group('9. 画面の決まり');
t('検索（名前・ふりがな・居室）・退居の方は出さない', C.searchResidents([{ id: '1', name: '架空 花子', kana: 'かくう はなこ', room: '201' }, { id: '2', name: '見本 太郎', kana: 'みほん', room: '102' }, { id: '3', name: '退居 見本', room: '101', active: false }], '').map((x) => x.id).join() === '2,1'
  && C.searchResidents([{ id: '1', name: '架空 花子', kana: 'かくう はなこ', room: '201' }], 'ハナコ').length === 1);
t('医療機関の候補（名前の重なりは1つ）', C.hospitalChoices([{ name: '見本病院', tel: '000' }, { name: '見本病院', tel: '111' }, { name: '' }]).length === 1);
t('端末に残すのは決まった値だけ（入力／紙の見た目）', C.pickPane('paper') === 'paper' && C.pickPane('<x>') === 'form' && C.pickPane(null) === 'form');

group('10. 施設情報の事故報告書の表記（accidentReport・代表者の決定 2026-11-28）');
{
  const esc = C.esc;
  const withAr = (ar) => Object.assign(JSON.parse(JSON.stringify(FAC)), { accidentReport: ar });
  const N3 = { 施設: '見本ホーム事業所', 訪問: '見本ヘルパー事業所', 通所: '見本デイ事業所' };
  const A3 = { 施設: '見本町１－２－３', 訪問: '見本町４－５－６', 通所: '見本町７－８－９' };
  const base = C.facOf(FAC);
  t('塊なし＝今と同じ（formalName・address）', JSON.stringify(C.facOf(FAC, null)) === JSON.stringify(base) && JSON.stringify(C.facOf(FAC, undefined)) === JSON.stringify(base)
    && base.offices['施設'].name === FAC.offices[0].formalName && base.offices['施設'].address === FAC.offices[0].address);
  t('塊が object でない（文字・一覧・数）＝今と同じ', ['見本', [1, 2], 5, true].every((v) => JSON.stringify(C.facOf(FAC, v)) === JSON.stringify(base)));
  const f3 = C.facOf(FAC, { officeNames: N3, officeAddresses: A3 });
  t('3つとも指定 → 名前と所在地が様式の書き方になる', C.OFFICE_KINDS.every((k) => f3.offices[k].name === N3[k] && f3.offices[k].address === A3[k]), f3.offices);
  t('事業所番号・法人名・市区町村は変えない', C.OFFICE_KINDS.every((k) => f3.offices[k].officeNo === base.offices[k].officeNo) && f3.corpName === base.corpName && f3.municipality === base.municipality);
  t('施設情報そのものに accidentReport があれば読む（省いた時）', JSON.stringify(C.facOf(withAr({ officeNames: N3, officeAddresses: A3 }))) === JSON.stringify(f3));
  t('第2引数があれば施設情報の中の accidentReport より第2引数（section の写し）を使う', C.facOf(withAr({ officeNames: N3 }), null).offices['施設'].name === base.offices['施設'].name);
  const f1 = C.facOf(FAC, { officeNames: { 訪問: '  見本ヘルパー事業所 ' } });
  t('1つだけ指定 → その事業所の名前だけ（前後の空白は除く）・ほかと所在地は今のまま', f1.offices['訪問'].name === '見本ヘルパー事業所' && f1.offices['施設'].name === base.offices['施設'].name
    && f1.offices['通所'].name === base.offices['通所'].name && C.OFFICE_KINDS.every((k) => f1.offices[k].address === base.offices[k].address));
  const bad = { officeNames: { 施設: 'あ'.repeat(61), 訪問: '', 通所: '見本デイ事業所' }, officeAddresses: { 施設: '見本\n町', 訪問: 5, 通所: '見本<町' } };
  const fb = C.facOf(FAC, bad);
  t('崩れた鍵（長すぎ・空・改行・< ・文字でない）は捨ててほかは効く', fb.offices['通所'].name === '見本デイ事業所' && fb.offices['施設'].name === base.offices['施設'].name && fb.offices['訪問'].name === base.offices['訪問'].name
    && C.OFFICE_KINDS.every((k) => fb.offices[k].address === base.offices[k].address), fb.offices);
  t('60字・80字ちょうどは使う・61字・81字は捨てる', C.facOf(FAC, { officeNames: { 施設: 'あ'.repeat(60) } }).offices['施設'].name === 'あ'.repeat(60)
    && C.facOf(FAC, { officeAddresses: { 施設: 'い'.repeat(80) } }).offices['施設'].address === 'い'.repeat(80)
    && C.facOf(FAC, { officeAddresses: { 施設: 'い'.repeat(81) } }).offices['施設'].address === base.offices['施設'].address);
  t('{ } > と制御文字（タブ）も捨てる', ['見本{', '見本}', '見本>', '見本\t事業所'].every((v) => C.facOf(FAC, { officeNames: { 施設: v } }).offices['施設'].name === base.offices['施設'].name));
  t('officeNames・officeAddresses が object でない時はその塊だけ捨てる', C.facOf(FAC, { officeNames: '見本', officeAddresses: { 施設: '見本町１－２－３' } }).offices['施設'].address === '見本町１－２－３');
  const noDay = JSON.parse(JSON.stringify(FAC)); noDay.offices = noDay.offices.filter((o) => o.kind !== '通所');
  const fn = C.facOf(noDay, { officeNames: { 通所: '見本デイ事業所', 施設: '見本ホーム事業所', 居宅: '見本居宅' } });
  t('offices に無い kind・知らない kind は捨てる', fn.offices['通所'].name === '' && fn.offices['施設'].name === '見本ホーム事業所' && !('居宅' in fn.offices));
  const lb = C.accidentLabelsOf(bad, FAC.offices);
  t('捨てた理由は場所と理由だけ（値を持たない）', lb.bad.length === 5 && lb.bad.every((b) => /^accidentReport\.office(Names|Addresses)\.(施設|訪問|通所)$/.test(b.where) && b.why.indexOf('あああ') < 0 && b.why.indexOf('見本') < 0), lb.bad);
  t('名前の無い事業所（get() が空で埋めた種類）は無いのと同じ', C.facOf({ offices: [{ kind: '施設', formalName: '見本ホーム', address: '' }, { kind: '通所', name: '', formalName: '', address: '' }] }, { officeNames: { 通所: '見本デイ事業所' } }).offices['通所'].name === '');
  t('塊なしは理由も無い', C.accidentLabelsOf(undefined, FAC.offices).bad.length === 0 && C.accidentLabelsOf(null, FAC.offices).bad.length === 0);

  /* 事業所を選んだ時・入居者を選んだ時に入る所在地 */
  let d = C.blankData(), pv = d.offices.slice();
  d = C.toggle(d, 'offices', '訪問'); d = C.linkOffices(d, pv, f3);
  t('事業所を選んだ時の所在地は様式の書き方・事業所番号は offices のまま', d.officeAddress === A3['訪問'] && d.officeNo === FAC.offices[1].officeNo);
  const fr = C.fromResident(C.blankData(), REC, f3, '2026-11-28');
  t('入居者を選んだ時の所在地は様式の書き方（施設）・法人名は今のまま', fr.data.officeAddress === A3['施設'] && fr.data.corpName === base.corpName && fr.data.offices.join() === '施設');
  const frRaw = C.fromResident(C.blankData(), REC, withAr({ officeAddresses: { 施設: '見本町１－２－３' } }), '2026-11-28');
  t('施設情報そのものを渡しても所在地は様式の書き方', frRaw.data.officeAddress === '見本町１－２－３');

  /* 保存の写し */
  const rep = C.blankReport({ id: 'K001', name: '架空 花子' }, '2026-11-28');
  rep.data = fr.data;
  const sv = C.toSave(rep, f3);
  t('保存の時に写す officeNames は様式の書き方（施設・訪問・通所の順）', JSON.stringify(sv.data.officeNames) === JSON.stringify([N3['施設'], N3['訪問'], N3['通所']]), sv.data.officeNames);
  const repNo = Object.assign({}, rep, { data: Object.assign({}, rep.data, { officeNames: [] }) });   // 写しの無い報告（写しがあると toSave は変えないため）
  t('塊なしの保存の写しは今と同じ（formalName）', JSON.stringify(C.toSave(repNo, FAC).data.officeNames) === JSON.stringify(FAC.offices.map((o) => o.formalName)));
  /* 保存済みの報告は写しのまま（後で施設情報を変えても追従しない） */
  const opened = C.fromRow({ id: 'r1', rev: 1, report_kind: 'first', data: C.toSave(repNo, FAC).data });
  const ph = C.paperHtml({ data: opened.data, kind: 'first', no: '', submit: '', fac: f3, over: {} });
  t('保存済みの報告を開くと、紙は保存した時の名前・所在地のまま（今の施設情報の書き方に変えない）', ph.indexOf(esc(FAC.offices[0].formalName)) >= 0 && ph.indexOf(N3['施設']) < 0 && opened.data.officeAddress === A3['施設']);
  /* 紙の HTML */
  const nd = C.blankData(); nd.offices = ['訪問'];
  const p3 = C.paperHtml({ data: nd, kind: 'first', no: '', submit: '', fac: f3, over: {} });
  t('紙の事業所（施設）名の並びに指定した名前が出る（丸は選んだ事業所）', C.OFFICE_KINDS.every((k) => p3.indexOf('aria-label="事業所：' + N3[k] + '"') >= 0) && /ar-o ar-on" data-g="offices" data-id="訪問"/.test(p3));
  const pe = C.paperHtml({ data: C.blankData(), kind: 'first', no: '', submit: '', fac: C.facOf(FAC, { officeNames: { 施設: '見本&"ホーム\'' } }), over: {} });
  t('指定した名前は紙でエスケープされる', pe.indexOf('見本&amp;&quot;ホーム&#39;') >= 0 && pe.indexOf('見本&"ホーム') < 0);
  const sh = C.sheetItems(nd, ['offices'], f3);
  t('別紙に回した時の名前も指定した名前', sh.length === 1 && sh[0].text.indexOf(N3['訪問'] + '（選択）') >= 0);
}

group('11. 事業所の名前の写しを保存し直しで変えない（反証レビュー 2026-11-28）');
{
  const N3 = { 施設: '見本ホーム事業所', 訪問: '見本ヘルパー事業所', 通所: '見本デイ事業所' };
  const OLD = ['旧い見本の施設', '旧い見本の訪問', ''];
  const FAC2 = JSON.parse(JSON.stringify(FAC)); FAC2.offices.forEach((o) => { o.formalName = '別の見本の' + o.kind; });
  const withAr = Object.assign(JSON.parse(JSON.stringify(FAC)), { accidentReport: { officeNames: N3 } });
  const kept = C.blankReport({ id: 'K001', name: '架空 花子' }, '2026-11-28'); kept.id = 'r9'; kept.data.officeNames = OLD.slice();
  t('(a) 写しのある報告は、名前の違う施設情報・accidentReport つき・読めない施設情報のどれで保存しても写しのまま',
    [FAC, FAC2, withAr, C.facOf(withAr), C.facOf(null), null, undefined, {}].every((f) => JSON.stringify(C.toSave(kept, f).data.officeNames) === JSON.stringify(OLD)));
  t('(a) 写しを1つだけ持つ報告（ほかは空）も写しのまま', JSON.stringify(C.toSave(Object.assign({}, kept, { data: Object.assign({}, kept.data, { officeNames: ['', '', '旧い見本のデイ'] }) }), withAr).data.officeNames) === JSON.stringify(['', '', '旧い見本のデイ']));
  const fresh = C.blankReport({ id: 'K001', name: '架空 花子' }, '2026-11-28');
  t('(b) 写しの無い報告は今の名前が写る（accidentReport があればその名前）', JSON.stringify(C.toSave(fresh, withAr).data.officeNames) === JSON.stringify([N3['施設'], N3['訪問'], N3['通所']])
    && JSON.stringify(C.toSave(fresh, FAC2).data.officeNames) === JSON.stringify(FAC2.offices.map((o) => o.formalName)));
  t('(b) 写しが全部空の報告も今の名前が写る・施設情報が読めなければ空のまま', JSON.stringify(C.toSave(Object.assign({}, fresh, { data: Object.assign({}, fresh.data, { officeNames: ['', ' ', ''] }) }), withAr).data.officeNames) === JSON.stringify([N3['施設'], N3['訪問'], N3['通所']])
    && C.toSave(fresh, C.facOf(null)).data.officeNames.every((x) => x === ''));
  const refilled = C.fromResident(kept.data, REC, withAr, '2026-11-28');
  t('(c) 入居者マスタから入れ直す道では、写しが今の名前になり、そのまま保存される', JSON.stringify(refilled.data.officeNames) === JSON.stringify([N3['施設'], N3['訪問'], N3['通所']])
    && JSON.stringify(C.toSave(Object.assign({}, kept, { data: refilled.data }), FAC).data.officeNames) === JSON.stringify([N3['施設'], N3['訪問'], N3['通所']]));
  t('(c) 入れ直しの時に施設情報が読めなければ、今の写しを残す', JSON.stringify(C.fromResident(kept.data, REC, C.facOf(null), '2026-11-28').data.officeNames) === JSON.stringify(OLD));
  const savedRow = { id: 'r9', rev: 1, resident_id: 'K001', resident_name: '架空 花子', report_kind: 'first', report_no: null, submit_date: '2026-11-20', prev_id: null, data: C.toSave(kept, FAC).data };
  const fu = C.followUp(savedRow, 'nth', '2026-11-28');
  t('(d) 写して続報を作ると元の報告の写しを引き継ぎ、保存しても変わらない', JSON.stringify(fu.data.officeNames) === JSON.stringify(OLD) && JSON.stringify(C.toSave(fu, withAr).data.officeNames) === JSON.stringify(OLD));
  t('(d) 紙と画面のチップの名前（officeLabels）は写しがあれば写し・無ければ今の施設情報', JSON.stringify(C.officeLabels(fu.data, withAr)) === JSON.stringify(OLD)
    && JSON.stringify(C.officeLabels(fresh.data, withAr)) === JSON.stringify([N3['施設'], N3['訪問'], N3['通所']]) && C.officeLabels(fresh.data, null).join('') === '');
  const pp = C.paperHtml({ data: fu.data, kind: 'nth', no: '2', submit: '', fac: withAr, over: {} });
  t('(d) 続報の紙は元の報告の名前で刷る（今の様式の名前にしない）', pp.indexOf('aria-label="事業所：旧い見本の施設"') >= 0 && pp.indexOf(N3['施設']) < 0);
  /* (e) SUFacility.get() の形（塊は sections の中）を1引数で渡す */
  const getShape = JSON.parse(JSON.stringify(FAC)); delete getShape.accidentReport; getShape.sections = { accidentReport: { officeNames: N3, officeAddresses: { 施設: '見本町１－２－３' } } };
  const fg = C.facOf(getShape);
  t('(e) get() の形を1引数で渡しても sections.accidentReport の様式の名前・所在地が効く', fg.offices['施設'].name === N3['施設'] && fg.offices['施設'].address === '見本町１－２－３' && fg.offices['通所'].name === N3['通所']);
  t('(e) asFac 経由（toSave・紙）でも同じ', JSON.stringify(C.toSave(fresh, getShape).data.officeNames) === JSON.stringify([N3['施設'], N3['訪問'], N3['通所']])
    && C.paperHtml({ data: C.blankData(), kind: 'first', fac: getShape, over: {} }).indexOf('aria-label="事業所：' + N3['訪問'] + '"') >= 0);
  t('(e) 最上位の accidentReport があればそれを先に読む', C.facOf(Object.assign({}, getShape, { accidentReport: { officeNames: { 施設: '最上位の見本' } } })).offices['施設'].name === '最上位の見本');
  /* (f) C1 の制御文字と行・段落の区切り */
  const base = C.facOf(FAC);
  t('(f) C1 の制御文字（U+0080・U+0085・U+009F）・U+2028・U+2029 を含む値は捨てる', ['\u0080', '\u0085', '\u009f', '\u2028', '\u2029'].every((c) => C.facOf(FAC, { officeNames: { 施設: '見本' + c + '事業所' }, officeAddresses: { 施設: '見本町' + c } }).offices['施設'].name === base.offices['施設'].name
    && C.facOf(FAC, { officeAddresses: { 施設: '見本町' + c } }).offices['施設'].address === base.offices['施設'].address));
  t('(f) U+00A0 より後の普通の文字（全角の数字・記号）は使う', C.facOf(FAC, { officeAddresses: { 施設: '見本町１－２－３・Ａ棟' } }).offices['施設'].address === '見本町１－２－３・Ａ棟');
}

group('控えのファイル（.txt）から欄へ入れる（2026-12-05）');
{
  const txt = '前置きの文\n◆発生日時：2026-12-04 18:05\n◆発生時状況、事故内容の詳細：\n居室で転倒（架空）\n二行目\n◆発生時の対応：見守りを強めた\n'
    + '◆再発防止の案：手すりを付ける\n◆氏名：架空 花子\n◆知らない欄：あいう\n◆その他 特記すべき事項：特記の文\n◆特記すべき事項：最後の欄';
  const r = C.parseImport(txt);
  t('日時を 発生日・時・分 に分ける', r.fields.occurDate === '2026-12-04' && r.fields.occurHour === '18' && r.fields.occurMin === '5');
  t('複数行の欄はそのまま・言い換えの欄名も読む', r.fields.detail === '居室で転倒（架空）\n二行目' && r.fields.response === '見守りを強めた' && r.fields.prevention === '手すりを付ける');
  t('「その他 特記すべき事項」は 4 の欄・「特記すべき事項」は 9 の欄', r.fields.special === '特記の文' && r.fields.note === '最後の欄');
  t('氏名など入居者マスタから入る欄は入れず、知らない欄と一緒に返す（捨てない）', !('name' in r.fields) && r.unknown.length === 2 && r.unknown[0].indexOf('氏名') === 0 && r.preamble === '前置きの文');
  t('入れる欄は決まった文字の欄だけ', Object.keys(r.fields).every((k) => C.IMPORT_KEYS.indexOf(k) >= 0) && C.IMPORT_KEYS.every((k) => C.KEYS.indexOf(k) >= 0));
  const bad = C.parseImport('◆発生日時：昨日の夕方\n◆発生時の対応：' + 'あ'.repeat(4001));
  t('読めない日付は入れずに知らせる（推測で埋めない）', !('occurDate' in bad.fields) && !('occurHour' in bad.fields) && bad.warns.some((w) => w.indexOf('日付が読めない') >= 0));
  t('上限を超える欄は切り詰めずに入れない', !('response' in bad.fields) && bad.warns.some((w) => w.indexOf('上限') >= 0));
  t('印が無いファイルは何も入れずに知らせる', Object.keys(C.parseImport('ただの文').fields).length === 0 && C.parseImport('ただの文').warns.length === 1);
  t('時刻の範囲外（25:00）は時刻だけ入れない', (function () { const x = C.parseImport('◆発生日時：2026-12-04 25:00'); return x.fields.occurDate === '2026-12-04' && !('occurHour' in x.fields); })());
  t('同じ欄が2回ある時は後の方を入れず知らせる', (function () { const x = C.parseImport('◆発生時の対応：一\n◆発生時の対応：二'); return x.fields.response === '一' && x.unknown.length === 1; })());
  /* 反証レビュー 2026-12-05: 日付の字数を決め打ちしない・日付が読めない時は時刻も入れない・午後と半・食い違う発生日 */
  /* 最後の数は、日時の知らせの数（全部は入らなかった欄を残りの文に出す時の「入れる欄の無い文があります」は数えない。残りの文に出ることは下の試験で確かめる） */
  const oc = (s) => { const x = C.parseImport('◆発生日時：' + s); return [x.fields.occurDate || '', x.fields.occurHour == null ? '-' : x.fields.occurHour, x.fields.occurMin == null ? '-' : x.fields.occurMin, x.warns.filter((w) => w.indexOf('入れる欄の無い文') < 0).length].join('|'); };
  t('月・日が1桁の日付でも時刻を正しく読む（2026/1/4 18:05）', oc('2026/1/4 18:05') === '2026-01-04|18|5|0');
  t('月・日が1桁の日付でも1桁の時刻を読む（2026-1-4 9:05）', oc('2026-1-4 9:05') === '2026-01-04|9|5|0');
  t('年月日の書き方と曜日つきも読む', oc('2026年12月4日(木) 18時05分') === '2026-12-04|18|5|0');
  t('年の無い日付は日付も時刻も入れずに知らせる', oc('12月4日(木) 18時05分') === '|-|-|1');
  t('午後の書き方は12を足す', oc('2026-12-04 午後6時5分') === '2026-12-04|18|5|0');
  t('「半」は30分', oc('2026-12-04 18時半') === '2026-12-04|18|30|0');
  t('日付だけなら時刻は入れず知らせもしない', oc('2026-12-04') === '2026-12-04|-|-|0');
  t('読めない時刻は入れずに知らせる（夕方）', oc('2026-12-04 夕方') === '2026-12-04|-|-|1');
  t('発生日と発生日時が食い違う時は日付も時刻も入れずに知らせる', (function () { const x = C.parseImport('◆発生日：2026-12-04\n◆発生日時：2026-12-05 7:00'); return !('occurDate' in x.fields) && !('occurHour' in x.fields) && x.warns.some((w) => w.indexOf('食い違う') >= 0); })());
  t('本文の中の「◇ 補足」の行で欄が切れない', C.parseImport('◆発生時の対応：a\n◇ 補足\n続き').fields.response === 'a\n◇ 補足\n続き');
  /* 再レビュー 2026-12-05: かっこの中の時刻・時刻の後ろの文・秒・T 区切り・後ろの PM・時刻の食い違い・◇ は知っている欄名だけ */
  t('かっこの中の時刻を黙って捨てない', oc('2026-12-04（18時）') === '2026-12-04|18|0|0' && oc('2026-12-04 (7:05)') === '2026-12-04|7|5|0');
  t('曜日のかっこは捨てる（金曜日・土・祝）', oc('2026-12-04（金曜日） 9:00') === '2026-12-04|9|0|0' && oc('2026-12-04 (土・祝) 9:00') === '2026-12-04|9|0|0');
  t('秒つき・T 区切りは時刻を読む', ['2026-12-04 18:05:30', '2026-12-04T18:05'].every((s) => oc(s) === '2026-12-04|18|5|0'));
  t('発生日時の2行目から後に文がある時は時刻を入れず、その文を残りの文へ回す（黙って捨てない）', (function () { const x = C.parseImport('◆発生日時：\n2026年12月4日\n18時05分'); const y = C.parseImport('◆発生日時：2026-12-04 18:05\n居室で発見'); return x.fields.occurDate === '2026-12-04' && !('occurHour' in x.fields) && x.unknown.some((u) => u.indexOf('18時05分') >= 0) && !('occurHour' in y.fields) && y.unknown.some((u) => u.indexOf('居室で発見') >= 0); })());
  t('控えから日付だけが入る時、今の時刻があれば時・分を空にする組を返す（無ければ何もしない）', (function () { const a = C.importTimeReset({ occurHour: '9', occurMin: '30' }, { occurDate: '2026-12-04' }); const b = C.importTimeReset({ occurHour: '', occurMin: '' }, { occurDate: '2026-12-04' }); const c = C.importTimeReset({ occurHour: '9', occurMin: '30' }, { occurDate: '2026-12-04', occurHour: '18', occurMin: '5' }); const src = { occurDate: '2026-12-04' }; C.importTimeReset({ occurHour: '9' }, src); return a.cleared && a.fields.occurHour === '' && a.fields.occurMin === '' && C.importOverwrites({ occurHour: '9', occurMin: '30' }, a.fields).length === 2 && !b.cleared && !('occurHour' in b.fields) && !c.cleared && c.fields.occurHour === '18' && !('occurHour' in src); })());
  /* 差分審査 5回目 2026-12-05: 時刻は決まった形だけを受け、ほかの字が残れば入れない（語を並べて止める作りをやめた） */
  t('時刻の後ろに文・範囲・時差・知らない時間帯の語があれば入れずに知らせる', ['18:05 居室にて', '18:05～18:10', '09:05 UTC', '6:05 よる', '6:05 ゆうがた', '6時5分 宵', '6:05 就寝前', '6:05 evening'].every((s) => oc('2026-12-04 ' + s) === '2026-12-04|-|-|1') && oc('2026-12-04T09:05:00-05:00') === '2026-12-04|-|-|1');
  t('日付の後ろの数字だけのかっこを時刻にくっつけない', oc('2026-12-04（1）8:05') === '2026-12-04|-|-|1');
  t('午前12時・午後12時・12 pm は読みが割れるので入れない', ['午前12時', '午前12:30', '午後12時', '12:05 pm'].every((s) => oc('2026-12-04 ' + s) === '2026-12-04|-|-|1') && oc('2026-12-04 午後0時') === '2026-12-04|12|0|0');
  t('日の後ろに空白が無く数字が続く日付は読まない', oc('2026/12/118:05') === '|-|-|1');
  t('曜日の英字に pm が付いたかっこは捨てない', oc('2026-12-04（Sunpm）6:05') === '2026-12-04|-|-|1');
  t('発生日時が読めない時は、◆発生の時・分から時刻を入れない', (function () { const a = C.parseImport('◆発生日時：2026-12-04 6時5分（夕食後）\n◆発生の時：6\n◆発生の分：5'); const b = C.parseImport('◆発生日時：令和8年12月4日 午後6時5分\n◆発生の時：6\n◆発生の分：5'); return a.fields.occurDate === '2026-12-04' && !('occurHour' in a.fields) && !('occurMin' in a.fields) && !('occurDate' in b.fields) && !('occurHour' in b.fields); })());
  t('発生日時の欄が2つあって食い違う時は、先の方を黙って入れず知らせる', (function () { const a = C.parseImport('◆発生日時：2026-12-04 18:05\n◆発生の日時：2026-12-05 6:00'); const b = C.parseImport('◆発生日時：2026-12-04 18:05\n◆発生の日時：2026-12-04 6:00'); return !('occurDate' in a.fields) && !('occurHour' in a.fields) && b.fields.occurDate === '2026-12-04' && !('occurHour' in b.fields) && a.warns.length === 1 && b.warns.length === 1; })());
  t('constructor など素のオブジェクトの名前の欄は入れずに残りの文へ回す', (function () { const x = C.parseImport('◆constructor：x\n◆toString：y'); return Object.keys(x.fields).length === 0 && x.unknown.length === 2; })());
  t('後ろの PM は12を足す・前後の両方は読まない', oc('2026-12-04 6:30 PM') === '2026-12-04|18|30|0' && oc('2026-12-04 午後6:30 PM') === '2026-12-04|-|-|1');
  t('発生日時と発生の時が食い違う時は時刻を入れずに知らせる', (function () { const x = C.parseImport('◆発生日時：2026-12-04 18:05\n◆発生の時：7'); return x.fields.occurDate === '2026-12-04' && !('occurHour' in x.fields) && !('occurMin' in x.fields) && x.warns.some((w) => w.indexOf('時刻が2か所') >= 0); })());
  t('発生日の欄も年月日の書き方を読む', C.parseImport('◆発生日：2026年12月4日').fields.occurDate === '2026-12-04');
  t('「◇ 場所：」のような知らない欄名の◇の行で欄が切れない', C.parseImport('◆発生時状況、事故内容の詳細：転倒\n◇ 場所：居室\n◇ 発見者：職員\n続き').fields.detail === '転倒\n◇ 場所：居室\n◇ 発見者：職員\n続き');
  /* 審査 3回目 2026-12-05: 後ろの p.m.・午後・夜で12時間ずれない・英語の曜日・◇で書いた控え・発生日の欄の時刻・次の行の時刻 */
  t('後ろの p.m.・P.M.・Pm は12を足す', ['6:30 p.m.', '6:30 P.M.', '6:30 Pm'].every((s) => oc('2026-12-04 ' + s) === '2026-12-04|18|30|0'));
  t('後ろの午後・夜・（午後）は12時間ずれうるので時刻を入れず知らせる', ['6:30 午後', '6時30分 午後', '6:30（午後）', '6:30 夜'].every((s) => oc('2026-12-04 ' + s) === '2026-12-04|-|-|1'));
  t('時刻の後ろに時間帯の語（夕食後・晩・昼食後）があれば、入れない側に倒して知らせる', ['18:05（夕食後）', '8時 晩', '1時 昼食後', '9:30。午後に発見'].every((s) => oc('2026-12-04 ' + s) === '2026-12-04|-|-|1'));
  t('日付の直後の (PM)・（ＰＭ）・(p.m.)・(Thu PM) は曜日として捨てず、時刻を入れずに知らせる', ['(PM) 9:30', '（ＰＭ）9:30', '(p.m.) 9:30', '(Thu PM) 9:30'].every((s) => oc('2026-12-04 ' + s) === '2026-12-04|-|-|1'));
  t('全角の点の ｐ．ｍ．・Ｐ．Ｍ． は12を足す', ['9:30 ｐ．ｍ．', '9:30 Ｐ．Ｍ．', '9:30 p．m．'].every((s) => oc('2026-12-04 ' + s) === '2026-12-04|21|30|0'));
  t('英語の曜日の長い名前・祝日つきも捨てる', oc('2026-12-04 (Wednesday) 21:00') === '2026-12-04|21|0|0' && oc('2026-12-04 (Sat/Hol) 9:00') === '2026-12-04|9|0|0');
  t('英語の曜日のかっこも捨てる', oc('2026-12-04 (Thu) 18:05') === '2026-12-04|18|5|0');
  t('日付だけの行の次の行の時刻は発生時刻にせず、知らせる', oc('2026-12-04\n10:00 受診') === '2026-12-04|-|-|1');
  /* 最終審査 2026-12-05: 欄が全部は入らなかった時は、その欄の元の文を丸ごと残りの文に出す（どの枝でも・半角に直す前の文） */
  t('日付が読めない発生日時・発生日・読めない時の欄の文は、2行目から後も残りの文に出す', (function () {
    const a = C.parseImport('◆発生日時：12月4日 18時\n居室Ａ１で転倒しているのを発見。頭部打撲の疑い');
    const b = C.parseImport('◆発生日：不明\n夜勤が22時に発見');
    const c = C.parseImport('◆発生の時：18\n夜勤が発見');
    return a.unknown.some((u) => u.indexOf('居室Ａ１で転倒しているのを発見。頭部打撲の疑い') >= 0) && b.unknown.some((u) => u.indexOf('夜勤が22時に発見') >= 0) && c.unknown.some((u) => u.indexOf('夜勤が発見') >= 0)
      && Object.keys(a.fields).length === 0 && Object.keys(b.fields).length === 0 && Object.keys(c.fields).length === 0;
  })());
  t('上限を超える欄は、入れずに残りの文に出す（決まりの「残りの文として見せる」）', (function () { const x = C.parseImport('◆その他 特記すべき事項：' + 'あ'.repeat(2100)); return Object.keys(x.fields).length === 0 && x.unknown.length === 1 && x.unknown[0].length > 2100; })());
  t('時か分の片方だけの控えは、控えにある方を入れ、無い方だけを空にする', (function () { const f = C.parseImport('◆発生日：2026-12-04\n◆発生の時：18').fields; const a = C.importTimeReset({ occurHour: '9', occurMin: '30' }, f); const b = C.importTimeReset({ occurHour: '', occurMin: '' }, f); return a.cleared && a.fields.occurHour === '18' && a.fields.occurMin === '' && !b.cleared && b.fields.occurHour === '18' && !('occurMin' in b.fields); })());
  t('◇で欄を書いた控えでは、知らない欄名の◇の行を前の欄に混ぜず残りの文へ回す', (function () { const x = C.parseImport('◇発生時状況、事故内容の詳細：転倒\n◇氏名：架空\n◇発生時の対応：見守り'); return x.fields.detail === '転倒' && x.fields.response === '見守り' && x.unknown.length === 1; })());
  t('「◆発生日」に書いた時刻も読み、発生の時と食い違えば入れない', C.parseImport('◆発生日：2026-12-04（12時ごろ）').fields.occurHour === '12' && !('occurHour' in C.parseImport('◆発生日：2026-12-04 18:05\n◆発生の時：7').fields));
  t('知らない欄だけの控えは「見つかりません」と言わない', (function () { const x = C.parseImport('◆氏名：x'); return x.warns.length === 1 && x.warns[0].indexOf('入れる欄の無い文') >= 0; })());
  const d = C.blankData(); d.detail = '前に書いた文'; d.response = '見守りを強めた';
  t('上書きになる欄だけを名前で返す（同じ文・空の欄は数えない）', JSON.stringify(C.importOverwrites(d, r.fields)) === JSON.stringify(['発生時状況、事故内容の詳細']));
  const nd = C.applyImport(d, r.fields);
  t('入れた後も元の data は変えず、ほかの欄は残る', d.detail === '前に書いた文' && nd.detail === r.fields.detail && nd.name === d.name && C.checkReport({ data: nd, report_kind: 'first', report_no: '', submit_date: '', resident_id: 'x', occurred_on: '' }).every((e) => e.indexOf('時刻') < 0));
  t('文字の欄の中の < > はそのまま文字として持つ（紙と画面はエスケープして描く）', C.parseImport('◆発生時の対応：<b>x</b>').fields.response === '<b>x</b>'
    && C.paperHtml({ data: C.applyImport(C.blankData(), { response: '<b>x</b>' }), kind: 'first', fac: FAC, over: {} }).indexOf('<b>x</b>') < 0);
}


group('期限の見張り（2026-12-06）: 施設情報の deadlines の確かめ');
{
  const OK = { firstDays: 5, firstNote: '見本の注記', finalDays: 30, finalNote: '見本の最終の注記', sourceUrl: 'https://example.jp/accident', checkedOn: '2026-12-06' };
  const dl = (o) => C.deadlinesOf({ deadlines: Object.assign({}, OK, o) });
  const strip = (o) => { const x = Object.assign({}, OK); Object.keys(o).forEach((k) => { if (o[k] === undefined) delete x[k]; else x[k] = o[k]; }); return C.deadlinesOf({ deadlines: x }); };
  t('正しい形は全部の項目を返す', JSON.stringify(dl({}).dl) === JSON.stringify(OK) && dl({}).bad.length === 0, dl({}));
  t('deadlines が無い・accidentReport が無い時は dl:null・bad なし', C.deadlinesOf({ officeNames: {} }).dl === null && C.deadlinesOf({}).bad.length === 0 && C.deadlinesOf(null).dl === null && C.deadlinesOf(undefined).bad.length === 0);
  t('任意の項目は書かなくてよい（finalDays は null・注記は空）', (function () { const r = strip({ firstNote: undefined, finalDays: undefined, finalNote: undefined }); return r.dl && r.dl.finalDays === null && r.dl.firstNote === '' && r.dl.finalNote === '' && r.bad.length === 0; })());
  t('必須が崩れたら丸ごと捨てる（firstDays 0・31・小数・文字／URL が http・空白・引用符・301字／日付が無い日）',
    [{ firstDays: 0 }, { firstDays: 31 }, { firstDays: 2.5 }, { firstDays: '5' }, { sourceUrl: 'http://example.jp/a' }, { sourceUrl: 'https://example.jp/a b' }, { sourceUrl: 'https://example.jp/"x' },
      { sourceUrl: 'https://example.jp/' + 'a'.repeat(290) }, { sourceUrl: 'https://example.jp/<x>' }, { checkedOn: '2026-02-30' }, { checkedOn: '2026/12/06' }]
      .every((o) => dl(o).dl === null && dl(o).bad.length >= 1)
    && strip({ firstDays: undefined }).dl === null && strip({ sourceUrl: undefined }).dl === null && strip({ checkedOn: undefined }).dl === null);
  t('知らない鍵があれば丸ごと捨て、鍵の名前と値は理由に出さない', (function () { const r = dl({ secretTel: '000-0000' }); return r.dl === null && r.bad.length === 1 && r.bad.every((b) => b.why.indexOf('secretTel') < 0 && b.why.indexOf('000-0000') < 0 && b.where === 'accidentReport.deadlines'); })());
  t('塊でない deadlines は bad', C.deadlinesOf({ deadlines: '5日' }).dl === null && C.deadlinesOf({ deadlines: [] }).bad.length === 1 && C.deadlinesOf({ deadlines: null }).bad.length === 1);
  t('任意の項目だけ崩れたらその項目だけ捨てる（finalDays 0・366・注記 81字・改行・< ）', (function () {
    const a = dl({ finalDays: 366 }), b = dl({ firstNote: 'あ'.repeat(81) }), c = dl({ finalNote: '見本\n注記' }), d = dl({ firstNote: '<b>' }), e = dl({ finalDays: 0 });
    return a.dl && a.dl.finalDays === null && a.bad.length === 1 && b.dl && b.dl.firstNote === '' && b.bad.length === 1 && c.dl && c.dl.finalNote === '' && d.dl && d.dl.firstNote === '' && e.dl && e.dl.finalDays === null
      && [a, b, c, d].every((r) => r.bad.every((x) => x.why.indexOf('あああ') < 0 && x.why.indexOf('<b>') < 0));
  })());
  t('accidentLabelsOf は deadlines を知らない項目にしない（ここでは確かめない）', C.accidentLabelsOf({ deadlines: { firstDays: 99 } }, FAC.offices).bad.length === 0
    && C.accidentLabelsOf({ other: 1 }, FAC.offices).bad[0].why.indexOf('officeNames・officeAddresses・deadlines') >= 0);
}

group('日付の数え方・鎖・見張り');
{
  t('addDays・daysBetween は日付の文字だけで数える（月末・閏年・年またぎ）', C.addDays('2026-12-30', 5) === '2027-01-04' && C.addDays('2028-02-28', 1) === '2028-02-29' && C.addDays('2026-03-01', -365) === '2025-03-01'
    && C.daysBetween('2026-12-30', '2027-01-04') === 5 && C.daysBetween('2027-01-04', '2026-12-30') === -5 && C.daysBetween('x', '2026-01-01') === null && C.addDays('2026-02-30', 1) === '');
  t('addMonths（年またぎ）', C.addMonths('2027-01', -1) === '2026-12' && C.addMonths('2026-12', 1) === '2027-01' && C.addMonths('2026-03', -11) === '2025-04' && C.addMonths('2026-13', 1) === '');
  const R = (id, o) => Object.assign({ id, resident_id: 'R9001', resident_name: '架空乃 花子', occurred_on: '2026-12-01', report_kind: 'first', report_no: null, submit_date: null, prev_id: null, updated_at: '2026-12-01T10:00:00Z', kind: ['fall'], place: ['room1'], careLevel: '要介護2', occurHour: '6' }, o);
  const TD = '2026-12-06';
  const rows = [R('a1', { submit_date: '2026-12-03', sent: true }), R('a2', { prev_id: 'a1', report_kind: 'nth', report_no: 2, updated_at: '2026-12-04T10:00:00Z', kind: ['drop'] }),
    R('b1', { resident_id: 'R9002', resident_name: '架空 二', occurred_on: '2026-12-05' }),
    R('c1', { prev_id: 'c2' }), R('c2', { prev_id: 'c1', report_kind: 'final', updated_at: '2026-11-01T00:00:00Z' }),
    R('d1', { prev_id: 'zz-none' })];
  const ch = C.chainsOf(rows, TD);
  const of = (id) => ch.find((c) => c.rowIds.indexOf(id) >= 0);
  t('続報は prev_id でたどって1つの鎖にまとめる・latest は番号の大きい続報', of('a1') === of('a2') && of('a1').rootId === 'a1' && of('a1').latest.id === 'a2' && of('a1').firstDone === true && of('a1').finalDone === false);
  t('輪になった prev_id は1つの鎖（根は輪の中のいちばん小さい id）・final が latest', of('c1') === of('c2') && of('c1').rootId === 'c1' && of('c1').latest.id === 'c2');
  t('行に無い prev_id はそこで止める（自分が根）', of('d1').rootId === 'd1' && of('d1').rowIds.length === 1);
  t('鎖の数は事故の数（4つ）', ch.length === 4, ch.map((c) => c.rowIds));
  t('提出日が今日より先・無い時は済みにしない', C.chainsOf([R('x1', { submit_date: '2026-12-07', sent: true })], TD)[0].firstDone === false && C.chainsOf([R('x1', { submit_date: null, sent: true })], TD)[0].firstDone === false
    && C.chainsOf([R('x1', { submit_date: '2026-12-06', sent: true })], TD)[0].firstDone === true);
  /* 反証レビュー 2026-12-06: 提出日は書く時に今日が入るので、保存しただけ（印 sent が偽）では出したことにしない */
  t('印 sent が無い・偽なら提出日が今日以前でも済みにしない（保存しただけ・印の無い前の報告）', C.chainsOf([R('x1', { submit_date: '2026-12-06' })], TD)[0].firstDone === false
    && C.chainsOf([R('x1', { submit_date: '2026-12-01', sent: false })], TD)[0].firstDone === false && C.chainsOf([R('x1', { submit_date: '2026-12-01', sent: 'true' })], TD)[0].firstDone === false
    && C.chainsOf([R('x1', { submit_date: '2026-12-01', data: { sent: true } })], TD)[0].firstDone === true);
  const DL = { firstDays: 5, firstNote: '', finalDays: 30, finalNote: '', sourceUrl: 'https://example.jp/accident', checkedOn: '2026-12-06' };
  const w = C.watchList(ch, DL, TD);
  t('第1報がまだ→第1報の期限（発生日＋5日）', (function () { const x = w.find((i) => i.rootId === 'b1'); return x && x.stage === 'first' && x.due === '2026-12-10' && x.days === 4; })(), w);
  t('第1報を出した→最終報告の期限（発生日＋30日）・latest の id を持つ', (function () { const x = w.find((i) => i.rootId === 'a1'); return x && x.stage === 'final' && x.due === '2026-12-31' && x.latestId === 'a2'; })(), w);
  t('最終報告を出していない鎖だけ（c は final が未提出なので残る）', w.length === 4);
  t('最終報告を出した鎖は見張らない', C.watchList(C.chainsOf([R('f1', { submit_date: '2026-12-02', sent: true }), R('f2', { prev_id: 'f1', report_kind: 'final', submit_date: '2026-12-05', sent: true })], TD), DL, TD).length === 0);
  t('最終報告を保存しただけ（sent 偽）では見張りから消えない（最終報告の期限で出る）', (function () {
    const x = C.watchList(C.chainsOf([R('f1', { submit_date: '2026-12-02', sent: true }), R('f2', { prev_id: 'f1', report_kind: 'final', submit_date: '2026-12-05' })], TD), DL, TD);
    return x.length === 1 && x[0].stage === 'final' && x[0].due === '2026-12-31';
  })());
  t('第1報を保存しただけ（sent 偽）では第1報の期限が出る・sent 真で提出日が今日以前なら出ない・提出日が先なら出る', (function () {
    const w0 = C.watchList(C.chainsOf([R('s1', { submit_date: TD, sent: false })], TD), DL, TD);
    const w1 = C.watchList(C.chainsOf([R('s1', { submit_date: TD, sent: true })], TD), DL, TD);
    const w2 = C.watchList(C.chainsOf([R('s1', { submit_date: '2026-12-08', sent: true })], TD), DL, TD);
    return w0.length === 1 && w0[0].stage === 'first' && w0[0].due === '2026-12-06' && w1.length === 1 && w1[0].stage === 'final' && w2.length === 1 && w2[0].stage === 'first';
  })());
  /* 構造の検品 2026-12-06 の 7: 第1報が出ていなくても、同じ鎖に出した第n報か最終報告があれば第1報は済み（仮置き） */
  t('出した第n報があれば第1報は済み（第1報の印が無くても）', (function () {
    const c = C.chainsOf([R('k1', { submit_date: '2026-12-02' }), R('k2', { prev_id: 'k1', report_kind: 'nth', report_no: 2, submit_date: '2026-12-04', sent: true })], TD)[0];
    const x = C.watchList([c], DL, TD);
    return c.firstDone === true && c.finalDone === false && x.length === 1 && x[0].stage === 'final';
  })());
  t('出した最終報告だけの鎖は第1報も最終報告も済み', (function () { const c = C.chainsOf([R('k1'), R('k3', { prev_id: 'k1', report_kind: 'final', submit_date: '2026-12-04', sent: true })], TD)[0]; return c.firstDone === true && c.finalDone === true; })());
  /* 構造の検品 2026-12-06 の 1: 取り消した行も鎖をつなぐのに使い、数える・見張る・latest・出したかは取り消していない行だけ */
  const CX = [R('t1', { submit_date: '2026-12-02', sent: true }), R('t2', { prev_id: 't1', report_kind: 'nth', report_no: 2, cancelled_at: '2026-12-03T00:00:00Z' }),
    R('t3', { prev_id: 't2', report_kind: 'final', submit_date: '2026-12-05', sent: true, updated_at: '2026-12-05T00:00:00Z' })];
  t('途中の報告を取り消しても鎖は1つ（第1報←取り消した第2報←最終報告）・見張りに出ない', (function () {
    const c = C.chainsOf(CX, TD);
    return c.length === 1 && c[0].rootId === 't1' && c[0].rowIds.join() === 't1,t3' && c[0].latest.id === 't3' && c[0].finalDone === true && C.watchList(c, DL, TD).length === 0;
  })(), C.chainsOf(CX, TD).map((c) => c.rowIds));
  t('取り消しを挟んだ鎖も集計は1件で再発0', (function () {
    const st = C.monthStats(C.chainsOf(CX, TD), '2026-12'); const rc = st.groups.find((x) => x.key === 'recur').rows;
    return st.total.cur === 1 && rc[0].cur === 0 && rc[1].cur === 1;
  })());
  t('取り消していない行が無い鎖は捨てる・取り消した行は latest にも出したかにも使わない', (function () {
    const a = C.chainsOf([R('g1', { cancelled_at: '2026-12-02' }), R('g2', { prev_id: 'g1', report_kind: 'nth', report_no: 2, cancelled_at: '2026-12-02' })], TD);
    const b = C.chainsOf([R('h1'), R('h2', { prev_id: 'h1', report_kind: 'final', submit_date: '2026-12-02', sent: true, cancelled_at: '2026-12-03' })], TD);
    return a.length === 0 && b.length === 1 && b[0].latest.id === 'h1' && b[0].firstDone === false && b[0].finalDone === false && b[0].rowIds.join() === 'h1';
  })());
  t('取り消した根の発生日・名前は使わない（取り消していない行から取る）', (function () {
    const c = C.chainsOf([R('u1', { occurred_on: '2026-11-01', resident_name: '取消乃 根', cancelled_at: '2026-12-01' }), R('u2', { prev_id: 'u1', report_kind: 'nth', report_no: 2, occurred_on: null, resident_name: '架空乃 花子' })], TD)[0];
    return c.rootId === 'u1' && c.occurred_on === '' && c.resident_name === '架空乃 花子' && c.latest.id === 'u2';
  })());
  t('finalDays が無い時は最終報告の期限なし（due・days が null・並びは最後）', (function () {
    const x = C.watchList(ch, Object.assign({}, DL, { finalDays: null }), TD); const last = x[x.length - 1];
    return last.due === null && last.days === null && last.stage === 'final' && x[0].due !== null;
  })());
  t('期限の早い順（過ぎた方が先）', (function () { const x = C.watchList(C.chainsOf([R('p1', { occurred_on: '2026-11-20' }), R('p2', { occurred_on: '2026-12-04' })], TD), DL, TD); return x[0].rootId === 'p1' && x[0].days === -11 && x[1].days === 3; })());
  /* 構造の検品 2026-12-06 の 2: 発生日の無い事故も見張りから漏らさない（期限を数えられない行・並びは最後） */
  t('deadlines が無い時は見張らない', C.watchList(ch, null, TD).length === 0);
  t('発生日の無い鎖は期限を数えられない行で出す（due・days が null・noDate・並びは最後・最終報告を出したら出ない）', (function () {
    const x = C.watchList(C.chainsOf([R('n1', { occurred_on: null }), R('p9', { occurred_on: '2026-12-04' }), R('n2', { resident_id: 'R9', occurred_on: '2026/12/01', submit_date: '2026-12-02', sent: true }),
      R('n3', { resident_id: 'R8', occurred_on: null, report_kind: 'final', submit_date: '2026-12-02', sent: true })], TD), Object.assign({}, DL, { finalDays: null }), TD);
    const nd = x.filter((i) => i.noDate);
    return x.length === 3 && x[0].rootId === 'p9' && nd.length === 2 && x[1].noDate && x[2].noDate && nd.every((i) => i.due === null && i.days === null && i.occurred_on === '')
      && nd.find((i) => i.rootId === 'n1').stage === 'first' && nd.find((i) => i.rootId === 'n2').stage === 'final' && JSON.parse(C.menuDue(x, TD)).open === 2;
  })());
  t('期限なし（最終報告の日数なし）の行は発生日なしの行より前', (function () {
    const x = C.watchList(C.chainsOf([R('n1', { occurred_on: null }), R('q1', { resident_id: 'R7', submit_date: '2026-12-02', sent: true })], TD), Object.assign({}, DL, { finalDays: null }), TD);
    return x.length === 2 && x[0].rootId === 'q1' && !x[0].noDate && x[0].due === null && x[1].noDate === true;
  })());
  t('daysText', C.daysText(-2) === '2日過ぎ' && C.daysText(0) === '今日まで' && C.daysText(3) === 'あと3日' && C.daysText(null) === '');
  const md = C.menuDue(w, TD);
  t('menuDue は期限の日付と期限なしの件数だけ（氏名・番号・発生日を入れない）', (function () {
    const o = JSON.parse(md);
    return o.v === 1 && o.at === TD && o.acc === true && Array.isArray(o.due) && o.open === 0 && md.indexOf('架空') < 0 && md.indexOf('R900') < 0 && md.indexOf('2026-12-01') < 0 && C.MENU_DUE_KEY === 'acc_menu_due';
  })(), md);
  t('menuDue は 500件まで・日付でない today は null・期限なしは open', JSON.parse(C.menuDue(Array(600).fill({ due: '2026-12-10' }), TD)).due.length === 500 && C.menuDue([], '2026/12/06') === null
    && JSON.parse(C.menuDue([{ due: null }, { due: null }], TD)).open === 2);
  t('acc_view は home・stats だけ（ほかは home）', C.pickView('stats') === 'stats' && C.pickView('home') === 'home' && C.pickView('work') === 'home' && C.pickView(null) === 'home');
}

group('月ごとの集計');
{
  const R = (id, o) => Object.assign({ id, resident_id: 'R9001', resident_name: '架空乃 花子', occurred_on: '2026-03-10', report_kind: 'first', report_no: null, submit_date: null, prev_id: null, updated_at: '2026-03-10T00:00:00Z', kind: ['fall'], place: ['room1'], careLevel: '要介護2', occurHour: '6' }, o);
  const rows = [
    R('m1', { kind: ['fall'], occurHour: '2' }),
    R('m2', { prev_id: 'm1', report_kind: 'final', updated_at: '2026-03-20T00:00:00Z', kind: ['fall', 'choke'], occurHour: '3', place: ['toilet', 'other'] }),
    R('m3', { resident_id: 'R9002', occurred_on: '2026-03-15', kind: [], place: null, careLevel: '', occurHour: '' }),
    R('m4', { resident_id: 'R9003', occurred_on: '2026-02-01', kind: ['med'], careLevel: '要支援1', occurHour: '23' }),
    R('m5', { resident_id: 'R9004', occurred_on: '2025-04-01', kind: ['drop'] }),
    R('m6', { resident_id: 'R9005', occurred_on: '2025-03-31', kind: ['drop'] }),
    R('m7', { resident_id: 'R9006', occurred_on: null })
  ];
  const st = C.monthStats(C.chainsOf(rows, '2026-12-06'), '2026-03');
  const g = (k) => st.groups.find((x) => x.key === k);
  const row = (k, label) => g(k).rows.find((r) => r.label === label);
  t('続報・最終報告は1件にまとめる（今月2件・前月1件・12か月4件）', st.total.cur === 2 && st.total.prev === 1 && st.total.y12 === 4, st.total);
  t('事故の種別は latest の値で数え、複数はそれぞれに数える', row('kind', '転倒').cur === 1 && row('kind', '誤嚥・窒息').cur === 1 && row('kind', '未記入').cur === 1 && row('kind', '誤薬、与薬もれ等').prev === 1 && row('kind', '転落').y12 === 1);
  t('時間帯の境（2時は0〜2時台・3時は3〜5時台・23時は21〜23時台・空は未記入）', row('band', '3〜5時台').cur === 1 && row('band', '0〜2時台').cur === 0 && row('band', '未記入').cur === 1 && row('band', '21〜23時台').prev === 1
    && g('band').rows.length === 9 && g('band').rows[0].label === '0〜2時台'
    && C.monthStats(C.chainsOf([R('h2', { occurHour: '2' })], '2026-12-06'), '2026-03').groups[1].rows[0].cur === 1);
  t('発生場所（複数・その他はそのまま「その他」・未記入）', row('place', 'トイレ').cur === 1 && row('place', 'その他').cur === 1 && row('place', '未記入').cur === 1 && row('place', '居室（個室）').y12 === 2);
  t('要介護度（未記入）', row('careLevel', '要介護2').cur === 1 && row('careLevel', '未記入').cur === 1 && row('careLevel', '要支援1').prev === 1);
  /* 2026-12-07（本人指示）: 「同じ方の同じ種類の再発」の群を末尾に足した */
  t('群の並びと名前', st.groups.map((x) => x.label).join() === '事故の種別,時間帯,発生場所,要介護度,再発の有無,同じ方の同じ種類の再発' && g('kind').rows.length === C.OPTS.kind.opts.length + 1 && g('kind').multi === true && g('band').multi === false);
  t('発生日の無い報告は数えず件数を notes に', st.notes.noDate === 1);
  t('年またぎ: 2027-01 の前月は 2026-12', (function () { const s2 = C.monthStats(C.chainsOf([R('y1', { occurred_on: '2026-12-31' }), R('y2', { resident_id: 'R9', occurred_on: '2027-01-01' })], '2027-01-05'), '2027-01'); return s2.prevYm === '2026-12' && s2.total.cur === 1 && s2.total.prev === 1 && s2.total.y12 === 2; })());
  t('月の形が違えば null', C.monthStats([], '2026-3') === null && C.monthStats([], '2026-13') === null);
  const recurOf = (list, ym) => C.monthStats(C.chainsOf(list, '2027-12-31'), ym).groups.find((x) => x.key === 'recur').rows;
  t('再発: 同じ日の2件は早い時刻の方が初回・後が再発', (function () { const r = recurOf([R('s1', { occurred_on: '2026-03-10', occurHour: '9' }), R('s2', { occurred_on: '2026-03-10', occurHour: '5' })], '2026-03'); return r[0].cur === 1 && r[1].cur === 1; })());
  t('再発: 366日前の前の事故は初回（前の事故が集計の月の外でも見る）', (function () { const r = recurOf([R('o1', { occurred_on: '2025-03-09' }), R('o2', { occurred_on: '2026-03-10' })], '2026-03'); return r[0].cur === 0 && r[1].cur === 1; })());
  t('再発: 365日前の前の事故は再発', (function () { const r = recurOf([R('o1', { occurred_on: '2025-03-10' }), R('o2', { occurred_on: '2026-03-10' })], '2026-03'); return r[0].cur === 1 && r[1].cur === 0; })());
  t('再発: 別の方の事故は数えない', (function () { const r = recurOf([R('q1', { resident_id: 'R1', occurred_on: '2026-03-01' }), R('q2', { resident_id: 'R2', occurred_on: '2026-03-02' })], '2026-03'); return r[1].cur === 2 && r[0].cur === 0; })());
  const html = C.statsHtml(C.monthStats(C.chainsOf(rows.concat([R('z1', { occurred_on: '2026-03-02', placeOther: 'ベランダ', kindOther: 'ベランダ', place: ['other'] })]), '2026-12-06'), '2026-03'));
  t('集計の HTML に氏名・番号・その他の文が出ない', html.indexOf('架空乃') < 0 && html.indexOf('花子') < 0 && html.indexOf('R9001') < 0 && html.indexOf('ベランダ') < 0 && /事故の集計　2026年3月/.test(html));
  t('集計の HTML に注記（まとめて1件・複数・再発の仮の決まり・発生日なしの件数）', html.indexOf('続報・最終報告をまとめて1件と数えます') >= 0 && html.indexOf('合計が件数と合わないことがあります') >= 0
    && html.indexOf('再発の数え方：同じ方の前の事故から1年以内（仮の決まり）') >= 0 && html.indexOf('発生日の無い報告書 1件は数えていません') >= 0);
  t('集計の HTML は型の名前が as- だけ・値は esc を通す', (function () {
    const cls = [...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(' '));
    const fake = { ym: '2026-03', prevYm: '2026-02', fromYm: '2025-04', total: { cur: 1, prev: 0, y12: 1 }, notes: { noDate: 0 }, groups: [{ key: 'kind', label: '<i>x</i>', multi: false, rows: [{ label: '<b>y</b>', cur: 1, prev: 0, y12: 1 }] }] };
    const h2 = C.statsHtml(fake);
    return cls.length > 5 && cls.every((c) => /^as-/.test(c)) && h2.indexOf('<b>y</b>') < 0 && h2.indexOf('&lt;b&gt;y') >= 0 && h2.indexOf('<i>x</i>') < 0;
  })());
  t('月が無い時の HTML', C.statsHtml(null).indexOf('as-none') >= 0);
  /* 構造の検品 2026-12-06 の 10・4 */
  t('再発は鎖を作る時に1回だけ作って鎖に持たせ、monthStats はそれを使う', (function () {
    const c = C.chainsOf([R('v1', { occurred_on: '2026-03-01' }), R('v2', { occurred_on: '2026-03-05' }), R('v3', { occurred_on: null })], '2026-12-06');
    const v2 = c.find((x) => x.rootId === 'v2'), v1 = c.find((x) => x.rootId === 'v1'), v3 = c.find((x) => x.rootId === 'v3');
    const flipped = c.map((x) => Object.assign({}, x, { recur: !x.recur }));
    const rc = C.monthStats(flipped, '2026-03').groups.find((x) => x.key === 'recur').rows;
    return v2.recur === true && v1.recur === false && v3.recur === false && rc[0].cur === 1 && rc[1].cur === 1
      && C.monthStats(flipped.filter((x) => x.rootId === 'v1'), '2026-03').groups.find((x) => x.key === 'recur').rows[0].cur === 1;
  })());
  t('上限に当たった注記（opts.cap）は集計の HTML に出る（画面と紙で同じ）・無ければ出ない', (function () {
    const ch2 = C.chainsOf([R('w1')], '2026-12-06');
    const h1 = C.statsHtml(C.monthStats(ch2, '2026-03', { cap: 5000 })), h0 = C.statsHtml(C.monthStats(ch2, '2026-03'));
    return h1.indexOf('新しい方から5000件だけを数えています（それより古い分は数えていません）') >= 0 && h0.indexOf('件だけを数えています') < 0 && C.monthStats(ch2, '2026-03').notes.cap === 0;
  })());
}


say('15. 再発防止策の実施の記録・同じ種類の再発・策の実施率（2026-12-07 本人指示）');
{
  const TD = '2026-12-07';
  /* 持ち方 */
  t('measures は KEYS にあり、既定は空の並び', C.KEYS.indexOf('measures') >= 0 && Array.isArray(C.blankData().measures) && C.blankData().measures.length === 0);
  const nm = C.normData({ measures: [{ text: ' 手すりを付ける ', owner: '架空 担当', due: '2026-12-01', doneOn: 'x', extra: 1 }, { text: '' }, 'abc', null, { review: 'a'.repeat(300) }] }).measures;
  t('normData: 空の策・形の違う策は持たない・前後の空白は削らない・知らない項目は捨てる・日付でない値は空・字数を切る',
    nm.length === 2 && nm[0].text === ' 手すりを付ける ' && nm[0].doneOn === '' && nm[0].extra === undefined && nm[1].review.length === 200 && Object.keys(nm[0]).sort().join() === 'doneOn,due,effOn,owner,review,reviewedOn,text', nm);
  t('normData: 20 まで', C.normData({ measures: Array.from({ length: 25 }, (_, i) => ({ text: 's' + i })) }).measures.length === C.M_MAX && C.M_MAX === 20);
  t('normData: 並びでなければ空', C.normData({ measures: 'x' }).measures.length === 0 && C.normData({ measures: { text: 'a' } }).measures.length === 0);
  const rep0 = C.blankReport({ id: 'R1', name: '架空' }, TD);
  t('空の策を足しただけでは保存した報告と同じ（変更なしと見る）', (function () { const a = JSON.parse(JSON.stringify(rep0)); a.data.measures = [C.blankMeasure()]; return C.sameReport(a, rep0); })());
  t('策の文を変えると変更あり', (function () { const a = JSON.parse(JSON.stringify(rep0)); a.data.measures = [Object.assign(C.blankMeasure(), { text: 'a' })]; return !C.sameReport(a, rep0); })());
  t('写した続報にも策は写る（数えるのは最終報告だけ）', (function () { const r = Object.assign({}, rep0, { id: 'A1', data: Object.assign(C.blankData(), { measures: [{ text: 'a', due: '2026-12-01' }] }) }); return C.followUp(r, 'final', TD).data.measures.length === 1; })());
  t('紙・別紙には策を出さない', (function () {
    const d = Object.assign(C.blankData(), { measures: [{ text: 'ZZ策のもじ', owner: 'ZZ担当' }] });
    return C.paperHtml({ data: d, kind: 'final', fac: null, over: {} }).indexOf('ZZ') < 0 && JSON.stringify(C.sheetItems(d, ['prevention'], null)).indexOf('ZZ') < 0;
  })());
  t('未記入の数は変わらない', JSON.stringify(C.missing(C.blankData())) === JSON.stringify(C.missing(Object.assign(C.blankData(), { measures: [{ text: 'a' }] }))));
  /* 確かめ */
  const chk = (ms) => C.checkReport(Object.assign({}, rep0, { report_kind: 'final', data: Object.assign(C.blankData(), { measures: ms }) }));
  t('確かめ: 策の文が無い策・実施の前の見直し・実施より前の見直し・日付の形・字数', chk([{ owner: 'a' }]).some((x) => /策の中身/.test(x)) && chk([{ text: 'a', reviewedOn: '2026-12-01' }]).some((x) => /実施した日を入れてから/.test(x))
    && chk([{ text: 'a', doneOn: '2026-12-05', reviewedOn: '2026-12-01' }]).some((x) => /実施した日より前/.test(x)) && chk([{ text: 'a', due: '2026/12/01' }]).some((x) => /期限の形/.test(x))
    && chk([{ text: 'a'.repeat(201) }]).some((x) => /200 字/.test(x)) && chk([{ text: 'a', owner: 'b', due: '2026-12-01', doneOn: '2026-12-02', reviewedOn: '2027-01-02', review: 'よい' }]).length === 0
    && chk(Array.from({ length: 21 }, () => ({ text: 'a' }))).some((x) => /20 まで/.test(x)) && chk([C.blankMeasure()]).length === 0);
  const chkT = (ms, kind) => C.checkReport(Object.assign({}, rep0, { report_kind: kind || 'final', report_no: kind === 'nth' ? '2' : '', data: Object.assign(C.blankData(), { measures: ms }) }), TD);
  t('確かめ: 今日より後の実施した日・見直した日は止める（今日ちょうどは通す・今日を渡さない時は見ない）', chkT([{ text: 'a', doneOn: '2026-12-08' }]).some((x) => /実施した日が、今日より後/.test(x))
    && chkT([{ text: 'a', doneOn: '2026-11-01', reviewedOn: '2027-12-01' }]).some((x) => /見直した日が、今日より後/.test(x))
    && chkT([{ text: 'a', doneOn: TD, reviewedOn: TD }]).length === 0 && chk([{ text: 'a', doneOn: '2026-12-08' }]).length === 0);
  t('確かめ: 委員会で見直した日（実施の前・実施より前・今日より後・形）', chkT([{ text: 'a', effOn: '2026-12-01' }]).some((x) => /実施した日を入れてから委員会で見直した日/.test(x))
    && chkT([{ text: 'a', doneOn: '2026-12-05', effOn: '2026-12-01' }]).some((x) => /委員会で見直した日が、実施した日より前/.test(x))
    && chkT([{ text: 'a', doneOn: '2026-11-01', effOn: '2027-12-01' }]).some((x) => /委員会で見直した日が、今日より後/.test(x))
    && chkT([{ text: 'a', doneOn: '2026-11-01', effOn: '2026/12/01' }]).some((x) => /委員会で見直した日の形/.test(x))
    && chkT([{ text: 'a', doneOn: '2026-11-01', effOn: TD }]).length === 0);
  t('確かめ: 最終報告でない区分では、見えない策の誤りで止めない', chkT([{ owner: 'a' }], 'nth').length === 0 && chkT([{ owner: 'a' }], 'first').length === 0 && chkT([{ owner: 'a' }], 'final').length === 1);
  t('状態: 今日より後の見直した日は見直していない扱い（見直しの時期から黙って外さない）', C.measureState({ text: 'a', doneOn: '2026-11-01', reviewedOn: '2027-12-01' }, TD).state === 'review');
  /* 見直しの日と状態 */
  t('見直しの日＝1か月後（月末は丸める・うるう年・年またぎ）', C.reviewDueOf('2026-01-31') === '2026-02-28' && C.reviewDueOf('2028-01-31') === '2028-02-29' && C.reviewDueOf('2026-12-15') === '2027-01-15'
    && C.reviewDueOf('2026-03-31') === '2026-04-30' && C.reviewDueOf('') === '' && C.reviewDueOf('2026-02-30') === '');
  const S = (m) => C.measureState(m, TD).state;
  t('状態: 期限切れは今日より前だけ（今日ちょうどは期限内）・期限なし', S({ due: '2026-12-06' }) === 'over' && S({ due: '2026-12-07' }) === 'open' && S({}) === 'nodue');
  t('状態: 今日より後の実施した日は実施していない扱い', S({ due: '2026-12-01', doneOn: '2026-12-08' }) === 'over');
  t('状態: 見直しの日が今日以前で見直していない＝見直しの時期・まだ先＝待ち・見直した日がある＝済み', S({ doneOn: '2026-11-07' }) === 'review' && S({ doneOn: '2026-11-08' }) === 'wait'
    && S({ doneOn: '2026-10-01', reviewedOn: '2026-11-01' }) === 'reviewed' && C.measureState({ doneOn: '2026-11-07' }, TD).date === '2026-12-07');
  /* 鎖と見張り */
  const R = (id, o) => Object.assign({ id, resident_id: 'R1', resident_name: '架空 花子', occurred_on: '2026-10-01', report_kind: 'first', report_no: null, submit_date: '2026-10-02', prev_id: null, updated_at: '2026-10-02T00:00:00Z', cancelled_at: null, kind: ['fall'], sent: true }, o);
  const MS = [{ text: '見守りを増やす', owner: '架空 職員', due: '2026-11-30' }, { text: 'センサーを置く', due: '2026-12-20' }, { text: '靴を替える', due: '2026-11-01', doneOn: '2026-11-01' }, { text: '済み', doneOn: '2026-10-01', reviewedOn: '2026-11-01' }];
  const rows = [R('a1'), R('a2', { prev_id: 'a1', report_kind: 'final', measures: MS })];
  const ch = C.chainsOf(rows, TD);
  t('鎖の策は最終報告の策', ch.length === 1 && ch[0].measures.length === 4);
  t('最終報告でない鎖の策は数えない（写した第n報の策と二重に数えない）', C.chainsOf([R('b1', { report_kind: 'nth', report_no: 2, measures: MS })], TD)[0].measures.length === 0);
  t('最終報告を取り消したら、その策は数えない', C.chainsOf([R('a1'), R('a2', { prev_id: 'a1', report_kind: 'final', measures: MS, cancelled_at: '2026-12-01T00:00:00Z' })], TD)[0].measures.length === 0);
  const mw = C.measureWatch(ch, TD);
  t('見張り: 期限切れと見直しの時期だけ・日付の早い順', mw.map((w) => w.state + ':' + w.date).join() === 'over:2026-11-30,review:2026-12-01' && mw[0].latestId === 'a2' && mw[0].text === '見守りを増やす' && mw[0].days === -7, mw);
  t('見張り: 施設情報の期限が無くても数える（期限の見張りと別）', C.watchList(ch, null, TD).length === 0 && mw.length === 2);
  /* メニューの控え */
  const md = C.menuDue([], TD, ch), mo = JSON.parse(md);
  t('控え: 策の期限（実施していない）と見直しの日（実施済み・見直していない）の日付だけ・早い順', JSON.stringify(mo.mDue) === '["2026-11-30","2026-12-20"]' && JSON.stringify(mo.mRev) === '["2026-12-01"]' && mo.due.length === 0 && mo.open === 0, mo);
  t('控え: 策の文・担当・氏名・番号を入れない', md.indexOf('見守り') < 0 && md.indexOf('架空') < 0 && md.indexOf('R1') < 0 && md.indexOf('a2') < 0);
  t('控え: chains を渡さなければ前の形（策の鍵なし）', JSON.parse(C.menuDue([], TD)).mDue === undefined);
  t('控えに書く物があるか', C.menuDueHas(md) && !C.menuDueHas(C.menuDue([], TD, [])) && C.menuDueHas(C.menuDue([{ due: '2026-12-10' }], TD, [])) && !C.menuDueHas('x'));
  /* 同じ種類の再発 */
  const rr = (id, occ, kind, res) => R(id, { occurred_on: occ, kind, resident_id: res || 'R1' });
  const ch2 = C.chainsOf([rr('k1', '2026-01-10', ['fall']), rr('k2', '2026-06-10', ['med']), rr('k3', '2026-09-10', ['fall', 'pica']), rr('k4', '2026-10-10', ['other']), rr('k5', '2026-11-10', ['other', 'unknown']),
    rr('k6', '2026-11-20', ['med'], 'R2'), rr('k7', '2027-11-01', ['fall'])], TD);
  const by = (id) => ch2.filter((c) => c.rootId === id)[0];
  t('同じ種類の再発: 同じ方・1年以内・種別が1つ以上重なる', by('k3').recurSame === true && by('k3').recur === true && by('k2').recur === true && by('k2').recurSame === false && by('k1').recurSame === false);
  t('同じ種類の再発: 「その他」「不明」どうしは同じ種類に数えない・別の方は数えない・1年を過ぎたら数えない', by('k5').recur === true && by('k5').recurSame === false && by('k6').recurSame === false && by('k7').recurSame === false);
  t('同じ種類の再発: 種別が空なら偽', C.chainsOf([rr('e1', '2026-01-01', []), rr('e2', '2026-02-01', [])], TD).every((c) => c.recurSame === false));
  const st2 = C.monthStats(ch2, '2026-09', { today: TD }), gs = st2.groups.filter((g) => g.key === 'recurSame')[0];
  t('集計: 同じ方の同じ種類の再発の群（今月・12か月）', gs && gs.rows[0].cur === 1 && gs.rows[1].cur === 0 && gs.rows[0].y12 === 1 && gs.rows[0].y12 + gs.rows[1].y12 === st2.total.y12, gs);
  /* 策の実施率 */
  const MR = [{ text: 'a', due: '2026-11-05', doneOn: '2026-11-04' }, { text: 'b', due: '2026-11-10', doneOn: '2026-11-20' }, { text: 'c', due: '2026-11-15' }, { text: 'd', due: '2026-11-30', doneOn: '2026-12-08' },
    { text: 'e', due: '2026-12-07' }, { text: 'f', due: '2026-12-20', doneOn: '2026-12-01' }, { text: 'g' }, { text: 'h', due: '2026-10-10', doneOn: '2026-10-10' }];
  const chR = C.chainsOf([R('m1', { report_kind: 'final', measures: MR })], TD);
  const sR = C.monthStats(chR, '2026-11', { today: TD }).measures;
  t('実施率: 期限の月で数え、期限の来た策（期限が今日より前か実施済み）を分母に・今日より後の実施した日は実施していない',
    sR.cur.due === 4 && sR.cur.done === 2 && sR.cur.ontime === 1 && sR.cur.rate === 50 && sR.prev.due === 1 && sR.prev.rate === 100 && sR.y12.due === 5 && sR.y12.done === 3 && sR.y12.rate === 60, sR);
  const sD = C.monthStats(chR, '2026-12', { today: TD }).measures;
  t('実施率: 期限がまだ来ていない策は数えず、実施済みなら数える・期限の無い策は数えない', sD.cur.due === 1 && sD.cur.done === 1 && sD.cur.rate === 100 && sD.noDue === 1, sD);
  t('実施率: 分母0は null（「—」）', C.monthStats(chR, '2025-01', { today: TD }).measures.cur.rate === null);
  t('実施率: 今日を渡さなければ数えない（前の呼び方）', C.monthStats(chR, '2026-11').measures === null);
  const html = C.statsHtml(C.monthStats(chR, '2026-11', { today: TD })), html0 = C.statsHtml(C.monthStats(chR, '2025-01', { today: TD }));
  t('集計の HTML: 策の実施率の表（率は % ・分母0は —）と同じ種類の再発の群', /策の実施率<\/th><td class="as-n">50%<\/td>/.test(html) && /期限の来た策/.test(html) && /同じ方の同じ種類の再発/.test(html) && /策の実施率<\/th><td class="as-n as-z">—<\/td>/.test(html0));
  t('集計の HTML に策の文・担当・氏名を出さない', (function () { const h = C.statsHtml(C.monthStats(ch, '2026-11', { today: TD })); return h.indexOf('見守り') < 0 && h.indexOf('架空') < 0 && h.indexOf('センサー') < 0; })());
}

say('16. ヒヤリハット（2026-12-08 本人指示）');
{
  const TD = '2026-12-08';
  const ok = { d: '2026-12-07', h: '14', place: ['hall'], kind: ['fall'], what: '立ち上がる時にふらついた', act: '支えて座ってもらった' };
  t('確かめ: 正しい形は断りなし', C.checkHy(ok, TD).length === 0, C.checkHy(ok, TD));
  t('確かめ: 日付が無い・先の日・62日より前は断る（62日前ちょうどは通す）', C.checkHy(Object.assign({}, ok, { d: '' }), TD).length === 1
    && C.checkHy(Object.assign({}, ok, { d: '2026-12-09' }), TD).length === 1 && C.checkHy(Object.assign({}, ok, { d: C.addDays(TD, -63) }), TD).length === 1
    && C.checkHy(Object.assign({}, ok, { d: C.addDays(TD, -62) }), TD).length === 0);
  t('確かめ: 時刻は空（分からない）か 0〜23 だけ', C.checkHy(Object.assign({}, ok, { h: '' }), TD).length === 0 && C.checkHy(Object.assign({}, ok, { h: '0' }), TD).length === 0
    && C.checkHy(Object.assign({}, ok, { h: '24' }), TD).length === 1 && C.checkHy(Object.assign({}, ok, { h: '1.5' }), TD).length === 1);
  t('確かめ: 場所・種類は様式の選択肢から1つ以上（知らない印は数えない）', C.checkHy(Object.assign({}, ok, { place: [] }), TD).length === 1 && C.checkHy(Object.assign({}, ok, { place: ['zzz'] }), TD).length === 1
    && C.checkHy(Object.assign({}, ok, { kind: ['__proto__'] }), TD).length === 1);
  t('確かめ: どうなりそうだったかは必須・400字まで、その場の対応は空でもよく400字まで', C.checkHy(Object.assign({}, ok, { what: '   ' }), TD).length === 1
    && C.checkHy(Object.assign({}, ok, { what: 'あ'.repeat(401) }), TD).length === 1 && C.checkHy(Object.assign({}, ok, { what: 'あ'.repeat(400) }), TD).length === 0
    && C.checkHy(Object.assign({}, ok, { act: '' }), TD).length === 0 && C.checkHy(Object.assign({}, ok, { act: 'い'.repeat(401) }), TD).length === 1);
  t('文の整え: < > { } は全角へ・制御文字は空白・改行は残す', C.hyText(' <b>{x}\u0007\r\nつぎ ') === '＜b＞｛x｝ \nつぎ');
  const pl = C.hyPayload(Object.assign({}, ok, { place: ['hall', 'hall', 'zzz'], act: '' }), 'hy-abc');
  t('送る形: 鍵・日付・時（数）・場所と種類（重ねない・知らない印を落とす）・文（空の対応は送らない）・氏名や番号の鍵は無い',
    pl.k === 'hy-abc' && pl.d === '2026-12-07' && pl.h === 14 && JSON.stringify(pl.place) === '["hall"]' && JSON.stringify(pl.kind) === '["fall"]' && pl.what === ok.what && !('act' in pl)
    && Object.keys(pl).sort().join() === 'd,h,k,kind,place,what', pl);
  t('送る形: 時刻が分からない時は null', C.hyPayload(Object.assign({}, ok, { h: '' }), 'k').h === null);
  const rows = C.hyRows([{ id: 'a', d: '2026-12-01', h: 3, place: ['hall', 'x'], kind: ['fall'], what: 'w', status: 'checked', rev: 2, mine: true },
    { id: 'b', d: 'bad', place: [], kind: [] }, null, { id: 5, d: '2026-12-01' }, { id: 'c', d: '2026-12-02', h: 'x', status: 'zzz' }]);
  t('読んだ行: 崩れた行は捨て、知らない場所は落とし、知らない状態は確かめ待ち・読めない時は時刻不明', rows.length === 2 && JSON.stringify(rows[0].place) === '["hall"]' && rows[0].h === 3
    && rows[1].status === 'open' && rows[1].h === null && rows[0].who === '', rows);
  t('時刻の文', C.hyHourText(null) === '時刻不明' && C.hyHourText(9) === '9時台');
  t('読む期間: 前の12か月の月初めから（400日まで）・日付でなければ空', C.hyFrom('2026-12-08') === '2025-12-01' && C.hyFrom('2026-12-31') === '2025-12-01' && C.hyFrom('x') === '');
  t('白紙の形: 今日・今の時', JSON.stringify(C.blankHy(TD, 9)) === JSON.stringify({ d: TD, h: '9', place: [], kind: [], what: '', act: '' }) && C.blankHy(TD, 'zz').h === '');

  /* 集計: 事故とヒヤリの比・場所と時間帯の重なり */
  const R = (id, o) => Object.assign({ id, resident_id: 'R9001', resident_name: '架空乃 花子', occurred_on: '2026-11-10', report_kind: 'first', report_no: null, submit_date: null, prev_id: null, updated_at: '2026-11-10T00:00:00Z', kind: ['fall'], place: ['hall'], careLevel: '要介護2', occurHour: '14' }, o);
  const ch = C.chainsOf([R('a1'), R('a2', { resident_id: 'R9002', occurred_on: '2026-11-20', place: ['room1'], occurHour: '2' }), R('a3', { resident_id: 'R9003', occurred_on: '2026-10-05', place: ['hall'], occurHour: '15' })], TD);
  const H = (id, d, h, place, status) => ({ id, d, h, place, kind: ['fall'], what: '架空の文', status: status || 'checked', rev: 1 });
  const hy = { state: 'ok', from: '2025-11-01', rows: [H('h1', '2026-11-02', 13, ['hall']), H('h2', '2026-11-03', 16, ['hall', 'dining']), H('h3', '2026-11-04', 14, ['hall']),
    H('h4', '2026-11-05', 14, ['hall'], 'open'), H('h5', '2026-10-01', 9, ['bath']), H('h6', '2026-11-06', null, ['toilet']), H('h7', '2025-10-30', 14, ['hall'])] };
  const st = C.monthStats(ch, '2026-11', { today: TD, hy });
  const Y = st.hy;
  t('比: 確かめた分だけ数える（確かめ待ちは別に数える）・12か月の外は数えない', Y.state === 'ok' && Y.count.cur === 4 && Y.count.prev === 1 && Y.count.y12 === 5 && Y.open.cur === 1 && Y.open.y12 === 1, Y);
  t('比: ヒヤリ ÷ 事故（小数1桁）', st.total.cur === 2 && Y.ratio.cur === 2 && st.total.prev === 1 && Y.ratio.prev === 1 && Y.ratio.y12 === Math.round(5 * 10 / 3) / 10, [st.total, Y.ratio]);
  const pi = (id) => C.OPTS.place.opts.map((o) => o.id).indexOf(id);
  t('重なり: 廊下の12〜14時台に事故1とヒヤリ2（13時と14時）・15〜17時台に事故1とヒヤリ1（16時）・確かめ待ちは入れない', Y.grid[pi('hall')][4].acc === 1 && Y.grid[pi('hall')][4].hy === 2
    && Y.grid[pi('hall')][5].acc === 1 && Y.grid[pi('hall')][5].hy === 1, Y.grid[pi('hall')]);
  t('重なり: 複数の場所はそれぞれに数える・時刻の無いヒヤリは「時刻不明」の列', Y.grid[pi('dining')][5].hy === 1 && Y.grid[pi('toilet')][8].hy === 1);
  t('重なり: 両方ある所を多い順に（場所・時間帯・数）・片方だけの所は入れない', Y.bothN === 2 && Y.both[0].place === C.OPTS.place.opts[pi('hall')].label.replace(/\n/g, '') && Y.both[0].band === '12〜14時台' && Y.both[0].acc === 1 && Y.both[0].hy === 2, Y.both);
  t('事故が0件の月の比は null（「—」）', C.monthStats([], '2026-11', { today: TD, hy }).hy.ratio.cur === null);
  t('読んだ期間が12か月に足りない時は注記の印（partial）', C.monthStats(ch, '2026-11', { today: TD, hy: Object.assign({}, hy, { from: '2026-06-01' }) }).hy.partial === true && Y.partial === false);
  {
    const P2 = C.monthStats(ch, '2026-11', { today: TD, hy: Object.assign({}, hy, { from: '2026-11-01' }) });
    const h2 = C.statsHtml(P2);
    t('読んでいない月の列は数えない印（unread）: 今月は読んだ・前月と直近12か月は読んでいない', P2.hy.unread.cur === false && P2.hy.unread.prev === true && P2.hy.unread.y12 === true && Y.unread.cur === false && Y.unread.y12 === false, P2.hy.unread);
    t('読んでいない列は件数・比を「—」にし（0件・1：0 と見せない）、重なりの表を出さずに断る', /ヒヤリの件数（確かめた分）<\/th><td class="as-n[^"]*">\d+<\/td><td class="as-n as-z">—<\/td><td class="as-n as-z">—<\/td>/.test(h2)
      && h2.indexOf('as-ov') < 0 && /ヒヤリを読んでいない月があるため/.test(h2), h2.slice(0, 900));
    const P3 = C.monthStats(ch, '2026-03', { today: TD, hy: Object.assign({}, hy, { from: '2026-06-01' }) });
    t('読んだ期間より前の月を選んだ時は今月・前月・直近12か月とも「—」', P3.hy.unread.cur && P3.hy.unread.prev && P3.hy.unread.y12 && !/>1：0</.test(C.statsHtml(P3)));
  }
  /* 場所と種類の印は共通 DB（統合 0187 の private.hy_bad）にも同じ一覧がある。ここを変える時は care-backend の 0187 の後の移行で hy_bad も直す（構造の検品 2026-12-08） */
  t('ヒヤリの場所の印は共通 DB の一覧と同じ（10種）', C.OPTS.place.opts.map((o) => o.id).sort().join() === ['room1', 'room2', 'toilet', 'hall', 'dining', 'bath', 'training', 'yard', 'outside', 'other'].sort().join(), C.OPTS.place.opts.map((o) => o.id));
  t('ヒヤリの種類の印は共通 DB の一覧と同じ（8種）', C.OPTS.kind.opts.map((o) => o.id).sort().join() === ['fall', 'pica', 'unknown', 'drop', 'med', 'other', 'choke', 'tube'].sort().join(), C.OPTS.kind.opts.map((o) => o.id));
  t('読めない・使えない・読み込み中は状態だけ', C.monthStats(ch, '2026-11', { hy: { state: 'ng' } }).hy.state === 'ng' && C.monthStats(ch, '2026-11', { hy: { state: 'none' } }).hy.state === 'none'
    && C.monthStats(ch, '2026-11', { hy: { state: 'loading' } }).hy.state === 'loading' && C.monthStats(ch, '2026-11', { hy: { state: 'zzz' } }).hy.state === 'ng');
  t('ヒヤリを渡さなければ前の形（hy は null・集計の HTML にヒヤリの節を出さない）', C.monthStats(ch, '2026-11', { today: TD }).hy === null && C.statsHtml(C.monthStats(ch, '2026-11', { today: TD })).indexOf('as-hy') < 0);
  const html = C.statsHtml(st);
  t('集計の HTML: 比の表（1：x・確かめ待ち）と重なりの表（★・事n／ヒn）と重なる所の文', /事故とヒヤリの比/.test(html) && />1：2<\/td>/.test(html) && /確かめ待ちのヒヤリ/.test(html)
    && /as-both"><span class="as-star">★<\/span><span class="as-a">事1<\/span><span class="as-h">ヒ2<\/span>/.test(html) && /事故とヒヤリが重なる所（多い順）/.test(html), '');
  t('集計の HTML にヒヤリの文・氏名・書いた人を出さない', html.indexOf('架空の文') < 0 && html.indexOf('架空乃') < 0);
  const hs = C.statsHtml(C.monthStats(ch, '2026-11', { today: TD, hy: { state: 'ok', from: '2025-11-01', rows: [H('x', '2026-11-02', 1, ['bath'], 'checked')].map((r) => Object.assign(r, { what: '<img src=x onerror=1>' })) } }));
  t('集計の HTML: 外からの値は esc を通る（中身の文はそもそも出さない）', hs.indexOf('<img') < 0);
  t('集計の HTML: 読めない時は断りの1行だけ', /ヒヤリハットを読めなかったため/.test(C.statsHtml(C.monthStats(ch, '2026-11', { hy: { state: 'ng' } }))));
}

say('17. 期間のまとめ（2026-12-09 本人指示・期間の単位・既定・文は仮置き）');
{
  const TD = '2026-12-09';
  /* 架空の毒入りの値（氏名・番号・その他の文・策の文・担当・ヒヤリの文・書いた人）。どれも集計にも HTML にも出てはいけない */
  const BAD = ['架空乃毒', 'R9X77', 'その他の毒文', '策の毒文', '担当の毒', 'ヒヤリの毒文', '書いた毒', '<script>', '居室の毒'];
  const R = (id, o) => Object.assign({ id, resident_id: 'R9X77', resident_name: '架空乃毒 花子', room: '居室の毒', occurred_on: '2026-10-10', report_kind: 'first', report_no: null, submit_date: null, prev_id: null,
    updated_at: '2026-10-10T00:00:00Z', kind: ['fall'], place: ['room1'], careLevel: '要介護2', occurHour: '6', kindOther: 'その他の毒文', placeOther: '<script>alert(1)</script>' }, o);
  const ms = (o) => Object.assign({ text: '策の毒文', owner: '担当の毒', due: '', doneOn: '', reviewedOn: '', review: '' }, o);
  const rows = [
    R('p1', { occurHour: '2' }),
    R('p2', { prev_id: 'p1', report_kind: 'final', updated_at: '2026-10-20T00:00:00Z', kind: ['fall', 'choke'], place: ['toilet', 'other'], occurHour: '3',
      measures: [ms({ due: '2026-10-25', doneOn: '2026-10-20' }), ms({ due: '2026-11-05', doneOn: '2026-11-10' }), ms({ due: '2026-11-30' }), ms({ due: '2026-12-31' }), ms({ due: '' })] }),
    R('p3', { resident_id: 'R9X78', occurred_on: '2026-11-15', kind: [], place: null, occurHour: '' }),
    R('p4', { resident_id: 'R9X79', occurred_on: '2026-07-01', kind: ['med'], occurHour: '23' }),
    R('p5', { resident_id: 'R9X80', occurred_on: '2026-09-30', kind: ['drop'], place: ['hall'], occurHour: '14' }),
    R('p6', { resident_id: 'R9X81', occurred_on: '2026-06-30', kind: ['drop'] }),
    R('p7', { resident_id: 'R9X82', occurred_on: null }),
    R('p8', { resident_id: 'R9X83', occurred_on: '2026-12-01', kind: ['pica'] }),
    R('p9', { resident_id: 'R9X84', occurred_on: '2026-08-01', report_kind: 'final', kind: ['fall'], measures: [ms({ due: '2026-08-10', doneOn: '2026-08-09' }), ms({ due: '2026-09-01' })] })
  ];
  /* 今の期間（10〜12月）: p1+p2 の鎖（転倒・誤嚥・窒息／トイレ・その他／3時）・p3（未記入）・p8（異食・今月）。前の期間（7〜9月）: p4・p5・p9。p6 は外・p7 は発生日なし */
  const ch = C.chainsOf(rows, TD);
  const H = (id, d, h, place, kind, status) => ({ id, d, h, place, kind, what: 'ヒヤリの毒文', act: 'ヒヤリの毒文', who: '書いた毒', checked_who: '書いた毒', status: status || 'checked', rev: 1 });
  const hy = { state: 'ok', from: '2025-12-01', rows: [H('h1', '2026-10-02', 1, ['room1'], ['fall']), H('h2', '2026-11-03', null, ['hall', 'dining'], ['fall', 'drop']),
    H('h3', '2026-12-04', 14, ['hall'], ['med'], 'open'), H('h4', '2026-08-05', 9, ['bath'], ['choke']), H('h5', '2026-06-30', 9, ['bath'], ['choke'])] };
  const st = C.periodStats(ch, '2026-10', '2026-12', { today: TD, hy });
  const g = (k) => st.groups.find((x) => x.key === k), row = (k, label) => g(k).rows.find((r) => r.label === label);
  t('期間: 3か月を選ぶと前の期間はすぐ前の3か月・年またぎ・12か月まで・逆・形の違いは null', st.prevFrom === '2026-07' && st.prevTo === '2026-09' && st.months === 3
    && C.periodOf('2026-01', '2026-02').prevFrom === '2025-11' && C.periodOf('2026-01', '2026-02').prevTo === '2025-12' && C.periodOf('2026-01', '2026-12').months === 12
    && C.periodOf('2026-01', '2027-01') === null && C.periodOf('2026-03', '2026-02') === null && C.periodOf('2026-3', '2026-04') === null && C.periodStats(ch, '2026-05', '2026-04') === null
    && C.periodOf('2026-05', '2026-05').prevFrom === '2026-04' && C.periodOf('2026-05', '2026-05').prevTo === '2026-04');
  t('事故の件数: 続報は1件にまとめ、期間の外は数えない（今3・前3）', st.total.acc.cur === 3 && st.total.acc.prev === 3, st.total.acc);
  t('事故の種別は latest で数え、複数はそれぞれ・未記入', row('kind', '転倒').acc.cur === 1 && row('kind', '誤嚥・窒息').acc.cur === 1 && row('kind', '異食').acc.cur === 1 && row('kind', '未記入').acc.cur === 1
    && row('kind', '転落').acc.prev === 1 && row('kind', '誤薬、与薬もれ等').acc.prev === 1 && row('kind', '転倒').acc.prev === 1);
  t('時間帯の境（3→3〜5・23→21〜23・14→12〜14・空は時刻不明）', g('band').rows.length === 9 && row('band', '3〜5時台').acc.cur === 1 && row('band', '0〜2時台').acc.cur === 0 && row('band', '時刻不明').acc.cur === 1
    && row('band', '21〜23時台').acc.prev === 1 && row('band', '12〜14時台').acc.prev === 1);
  t('発生場所（複数・その他は名前だけ・未記入）', row('place', 'トイレ').acc.cur === 1 && row('place', 'その他').acc.cur === 1 && row('place', '未記入').acc.cur === 1 && row('place', '廊下').acc.prev === 1);
  t('ヒヤリ: 確かめた分だけ数え、確かめ待ちは件数だけ・期間の外は数えない', st.total.hy.cur === 2 && st.total.hy.prev === 1 && st.total.hyOpen.cur === 1 && st.total.hyOpen.prev === 0, st.total);
  t('ヒヤリ: 種類・時間帯（時刻なしは時刻不明）・場所（複数はそれぞれ）', row('kind', '転倒').hy.cur === 2 && row('kind', '転落').hy.cur === 1 && row('kind', '誤薬、与薬もれ等').hy.cur === 0
    && row('band', '0〜2時台').hy.cur === 1 && row('band', '時刻不明').hy.cur === 1 && row('place', '廊下').hy.cur === 1 && row('place', '食堂等共用部').hy.cur === 1 && row('kind', '誤嚥・窒息').hy.prev === 1);
  /* 策: 今の期間（期限 10〜12月）: 10/25 期限内に実施・11/05 期限後に実施・11/30 期限切れ（未実施）・12/31 はまだ来ていない・期限なし。前の期間: 8/10 実施・9/01 未実施 */
  const M = st.measures;
  t('策の実施率: 期限の月で数え、まだ来ていない策と期限の無い策は数えない', M.cur.due === 3 && M.cur.done === 2 && M.cur.ontime === 1 && M.cur.rate === 66.7 && M.prev.due === 2 && M.prev.done === 1 && M.prev.rate === 50 && M.noDue === 1, M);
  t('策の数え方は月ごとの集計と同じ（同じ月を1か月の期間で数えると一致）', (function () {
    const a = C.periodStats(ch, '2026-11', '2026-11', { today: TD }).measures.cur, b = C.monthStats(ch, '2026-11', { today: TD }).measures.cur;
    return a.due === b.due && a.done === b.done && a.ontime === b.ontime && a.rate === b.rate;
  })());
  t('今日を渡さなければ策は数えない（null）', C.periodStats(ch, '2026-10', '2026-12').measures === null);
  t('注記: 発生日なしの件数・終了月が今月（途中）・まだ来ていない月', st.notes.noDate === 1 && st.notes.partial === true && st.notes.future === false
    && C.periodStats(ch, '2026-11', '2027-01', { today: TD }).notes.future === true && C.periodStats(ch, '2026-07', '2026-09', { today: TD }).notes.partial === false);
  const s2 = C.periodStats(ch, '2026-10', '2026-12', { today: TD, hy: Object.assign({}, hy, { from: '2026-08-15' }) });
  t('ヒヤリを読んだ日より前に始まる期間は unread（今の期間は読んだ・前の期間は読んでいない）', s2.unread.hy.cur === false && s2.unread.hy.prev === true && st.unread.hy.prev === false);
  const s3 = C.periodStats(ch, '2026-10', '2026-12', { today: TD, cap: 5000 });
  t('事故の上限に当たった時、いちばん古い発生日より前に始まる期間は unread', s3.unread.acc.prev === false && s3.unread.acc.cur === false
    && C.periodStats(C.chainsOf(rows.filter((r) => r.id === 'p8'), TD), '2026-10', '2026-12', { today: TD, cap: 5000 }).unread.acc.cur === true
    && C.periodStats(ch, '2026-10', '2026-12', { today: TD }).unread.acc.prev === false);
  t('上限の境目: いちばん古い発生日が期間の初日ちょうどなら、その期間は読めていない側に倒す', C.periodStats(C.chainsOf([R('e1', { occurred_on: '2026-10-01' })], TD), '2026-10', '2026-12', { today: TD, cap: 5000 }).unread.acc.cur === true);
  const capH = C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD, cap: 5000 }));
  const capM = (capH.split('ap-m')[1] || '').split('</table>')[0];
  t('上限の注記に「再発防止策の数は欠けている場合があるため「—」」', /再発防止策の数は欠けている場合があるため「—」/.test(capH));
  t('上限に当たった時、再発防止策の表の数と率は全部「—」（0 や低い率と見せない）', capM.length > 0 && !/>\d+%?</.test(capM) && !/>[+−±]\d/.test(capM) && /再発防止策の実施率 —（前の期間 —）/.test(capH));
  t('上限に当たっていない時は、再発防止策の表に数を出す', />\d+</.test((C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD })).split('ap-m')[1] || '').split('</table>')[0]));
  t('ヒヤリの前の期間を読んでいない時は、期間を短くすれば比べられることを注記する', /前の月までの期間なら6か月まで比べられます/.test(C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD, hy: Object.assign({}, hy, { from: '2026-08-15' }) }))));
  const html = C.periodHtml(st);
  const allText = html + JSON.stringify(st);
  t('氏名・番号・居室・その他の文・策の文・担当・ヒヤリの文・書いた人を集計にも HTML にも出さない', BAD.every((w) => allText.indexOf(w) < 0), BAD.filter((w) => allText.indexOf(w) >= 0));
  t('HTML: 題・期間・要点の1行（事故・ヒヤリ・策の実施率と前の期間）', /事故・ヒヤリハットのまとめ　2026年10月〜12月/.test(html) && /前の期間＝2026年7月〜9月（同じ長さのすぐ前）/.test(html)
    && /<span class="ap-pt">事故 3件（前の期間 3件・±0）<\/span><span class="ap-sep">／<\/span><span class="ap-pt">ヒヤリ 2件（前の期間 1件・\+1）<\/span><span class="ap-sep">／<\/span><span class="ap-pt">再発防止策の実施率 66\.7%（前の期間 50%）<\/span>/.test(html), html.slice(0, 500));
  t('HTML: 表は件数・事故の種別・時間帯・発生場所・再発防止策の実施（事故とヒヤリを今の期間・前の期間・増減で並べる）', ['>件数<', '>事故の種別<', '>時間帯<', '>発生場所<', '再発防止策の実施<'].every((x) => html.indexOf(x) >= 0)
    && (html.match(/>今の期間</g) || []).length === 11   /* 2026-12-16: 市への報告の表（今の期間・前の期間・増減）を足して 9→10・2026-12-18: 策の効き目の表を足して 10→11 */
    && /<th scope="row" class="as-l">転倒<\/th><td class="as-n">1<\/td><td class="as-n">1<\/td><td class="as-n ap-d as-z">±0<\/td><td class="as-n">2<\/td><td class="as-n as-z">0<\/td><td class="as-n ap-d">\+2<\/td>/.test(html)
    && /策の実施率<\/th><td class="as-n">66\.7%<\/td><td class="as-n">50%<\/td><td class="as-n ap-d">\+16\.7ポイント<\/td>/.test(html));
  t('増減の字（+n・−n・±0・—）', C.diffText(-2) === '−2' && C.diffText(3) === '+3' && C.diffText(0) === '±0' && C.diffText(null) === '—');
  const h2 = C.periodHtml(s2);
  t('HTML: 読んでいない列は件数・増減とも「—」（0件と見せない）と注記', /<th scope="row" class="as-l">件数<\/th><td class="as-n">3<\/td><td class="as-n">3<\/td><td class="as-n ap-d as-z">±0<\/td><td class="as-n">2<\/td><td class="as-n as-z">—<\/td><td class="as-n ap-d as-z">—<\/td>/.test(h2)
    && /2026年8月15日 から後の分だけを読んでいます/.test(h2) && /ヒヤリ 2件（前の期間 —・—）/.test(h2));
  t('HTML: ヒヤリを読めない・読み込み中・まだ使えない時はヒヤリの欄を「—」にして断る', /ヒヤリハットを読めなかったため、ヒヤリの欄は「—」です/.test(C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD, hy: { state: 'ng' } })))
    && /ヒヤリハットを読み込んでいます/.test(C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD, hy: { state: 'loading' } })))
    && /まだ使えません/.test(C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD, hy: { state: 'none' } }))));
  t('HTML: ヒヤリを渡さなければヒヤリの要点も確かめ待ちの行も出さない', (function () { const x = C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD })); return x.indexOf('ヒヤリ 0件') < 0 && x.indexOf('ap-sub') < 0 && x.indexOf('>ヒヤリ ') < 0; })());
  t('HTML: 上限の注記・途中の月の注記・発生日なしの注記', /新しい方から5000件だけを数えています/.test(C.periodHtml(s3)) && /終了月は今月で、まだ途中です/.test(html) && /発生日の無い報告書 1件は数えていません/.test(html));
  t('HTML: 型の名前は as- と ap- だけ・値は esc を通す・期間が無い時は断りの1行', (function () {
    const cls = [...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(' '));
    const fake = JSON.parse(JSON.stringify(st)); fake.groups[0].label = '<i>x</i>'; fake.groups[0].rows[0].label = '<b>y</b>';
    const hf = C.periodHtml(fake);
    return cls.every((c) => /^a[sp]-/.test(c)) && hf.indexOf('<b>y</b>') < 0 && hf.indexOf('&lt;b&gt;y') >= 0 && hf.indexOf('<i>x</i>') < 0 && C.periodHtml(null).indexOf('as-none') >= 0;
  })());
  t('acc_view に period を足した（ほかは home）', C.pickView('period') === 'period' && C.pickView('stats') === 'stats' && C.pickView('periodx') === 'home');
  t('月ごとの集計の策の数えは前の形のまま（1か所へ寄せても鍵の並びと値の向きは同じ）', (function () { const m = C.monthStats(ch, '2026-11', { today: TD }); return Object.keys(m.measures).join() === 'cur,prev,y12,noDue' && m.measures.y12.due >= m.measures.cur.due && C.monthStats(ch, '2026-11').measures === null; })());
}

/* 18. 市への報告の下書き（2026-12-13・本人指示）: 決まった語の判定・様式の版・下書きの欄・Word の中身・メニューの控えの c1 */
group('18. 市への報告の下書き');
{
  /* 判定（決まった語だけ・推測しない） */
  t('判定: 入院・死亡・受診・救急搬送・骨折・誤薬・誤嚥は「要る」・理由は重ねない', (function () {
    const a = C.cityNeed({ severity: ['admit', 'death'], consult: ['ambulance'], diag: ['fracture'], kind: ['med', 'choke'] });
    return a.need && a.reasons.join() === '入院,死亡,救急搬送,骨折,誤薬・与薬もれ,誤嚥・窒息';
  })(), C.cityNeed({ severity: ['admit', 'death'] }));
  t('判定: 転倒だけ・何も無い・知らない値は「当たらない」', !C.cityNeed({ kind: ['fall'], place: ['toilet'] }).need && !C.cityNeed({}).need && !C.cityNeed(null).need && !C.cityNeed({ severity: ['x'], kind: 'med' }).need);
  t('判定: 死亡年月日だけでも「死亡」・その他の程度だけでは当たらない', C.cityNeed({ deathDate: '2026-12-01' }).reasons.join() === '死亡' && !C.cityNeed({ severity: ['other'], severityOther: '入院した' }).need);
  t('判定: 期限の材料の行（上の段に鍵）も同じに読む', C.cityNeed({ id: '1', severity: ['outpatient'] }).reasons.join() === '受診・応急処置');

  /* 様式の版（施設情報の accidentReport.form） */
  const F = { version: '2020-04-01', versionNote: '様式ファイルの更新日', sourceUrl: 'https://example.jp/accident', checkedOn: '2026-12-13' };
  const fo = (x, td) => C.formOf({ form: x }, td === undefined ? '2026-12-13' : td);
  t('様式の版: 正しい形は読む・無ければ f:null で崩れなし', JSON.stringify(fo(F).f) === JSON.stringify(F) && fo(F).bad.length === 0 && C.formOf({}).f === null && C.formOf({}).bad.length === 0 && C.formOf(null).f === null);
  t('様式の版: 必須が崩れたら使わない（日付の形・実在しない日・今日より先・http・空白入りの URL・知らない項目・確かめた日より後の版）',
    [{ version: '2020/04/01' }, { version: '2022-02-30' }, { version: '2026-12-14' }, { checkedOn: '2026-12-14' }, { sourceUrl: 'http://example.jp' }, { sourceUrl: 'https://a b' }, { extra: 1 }, { version: '2026-12-13', checkedOn: '2026-12-01' }, { checkedOn: undefined }]
      .every((o) => { const r = fo(Object.assign({}, F, o)); return r.f === null && r.bad.length > 0; }) && fo('x').f === null);
  t('様式の版: 任意の注記だけ崩れたら注記だけ使わない（値は理由に出さない）', (function () {
    const r = fo(Object.assign({}, F, { versionNote: 'a<b' }));
    return r.f && r.f.versionNote === '' && r.bad.length === 1 && JSON.stringify(r.bad).indexOf('a<b') < 0;
  })());
  t('様式の版: 知らない項目の名前は理由に出さない', JSON.stringify(fo(Object.assign({}, F, { '秘密の値': 1 })).bad).indexOf('秘密の値') < 0);
  t('様式の版: 画面の1行（版の日付・注記・確かめた日）と、180日を過ぎたら確かめ直し', (function () {
    const l = C.formLine(fo(F).f, '2026-12-13'), s = C.formLine(fo(F).f, '2027-06-12'), n = C.formLine(null, '2026-12-13');
    return l.text === '様式の版：2020年4月1日（様式ファイルの更新日）・2026年12月13日に公開の頁で確かめた' && !l.stale && s.stale && s.days === 181 && !C.formLine(fo(F).f, '2027-06-11').stale && /書いていません/.test(n.text) && !n.stale;
  })());
  t('様式の版: 事業所名の確かめ（accidentLabelsOf）は form を知らない項目にしない', C.accidentLabelsOf({ form: F }, []).bad.length === 0 && C.accidentLabelsOf({ formx: F }, []).bad.length === 1);
  t('様式の版: 期限の確かめ（deadlinesOf）は form があっても今までどおり', C.deadlinesOf({ form: F, deadlines: { firstDays: 5, sourceUrl: 'https://example.jp/a', checkedOn: '2026-12-06' } }).dl.firstDays === 5);

  /* 下書き（様式の 1〜9 の欄に当てはめる） */
  const fac = { municipality: '見本市', corpName: '見本法人', offices: [{ kind: '施設', formalName: '見本ホーム', officeNo: '0000000001', address: '見本町1' }, { kind: '訪問', formalName: '見本訪問' }] };
  const data = { severity: ['admit'], name: '試験 花子', age: '88', gender: 'f', offices: ['施設'], serviceKinds: ['in'], corpName: '見本法人', officeNo: '0000000001', officeAddress: '見本町1',
    occurDate: '2026-12-10', occurHour: '7', occurMin: '30', place: ['toilet', 'other'], placeOther: '物置', kind: ['fall'], detail: '1行目\n2行目 <b>&', diag: ['fracture'], fracturePart: '右大腿骨',
    agencies: ['police'], agencyPolice: '見本署', familyRel: ['child'], familyDate: '2026-12-10', cause: '原因', prevention: '策', note: '' };
  const dr = C.cityDraft({ data, kind: 'first', submit: '2026-12-11', fac });
  const row = (n, lab) => { const s = dr.sections.find((x) => x.n === n); const r = s && s.rows.find((x) => x.label === lab); return r ? r.text : null; };
  t('下書き: 題は施設情報の市区町村・報告区分と提出日・注記2行', dr.title === '事故報告書　（事業者→見本市）' && /^■第1報　□第　報　□最終報告　　提出日：西暦 2026 年 12 月 11 日$/.test(dr.head) && dr.notes.length === 2 && /５日以内/.test(dr.notes[0]));
  t('下書き: 様式の 1〜9 の節がこの順', dr.sections.map((s) => s.n).join('') === '123456789');
  t('下書き: 選択肢は ■□ で並び、その他（）の中身・骨折の部位・警察署名を添える', row('1', '事故状況の程度') === '□受診（外来・往診）、自施設で応急処置　■入院　□死亡　□その他（）'
    && /■トイレ/.test(row('4', '発生場所')) && /■その他（物置）/.test(row('4', '発生場所')) && /■骨折（部位：右大腿骨）/.test(row('5', '診断内容')) && /■警察（警察署名：見本署）/.test(row('6', '連絡した関係機関（連絡した場合のみ）'))
    && /■子　/.test(row('6', '家族等への報告（報告した家族等の続柄）')), dr.sections);
  t('下書き: 事業所は選んだ所の名前・サービス種別は記録の選択・日時は様式の書き方', row('2', '事業所（施設）名') === '見本ホーム' && row('2', 'サービス種別') === '入所'
    && row('4', '発生日時') === '西暦 2026 年 12 月 10 日　7 時 30 分頃（24時間表記）' && row('3', '氏名・年齢・性別') === '氏名：試験 花子　年齢：88　性別：□男性　■女性');
  t('下書き: 長文はそのまま（切り詰めない）・7〜9 は欄の名前なしの1行', row('4', '発生時状況、事故内容の詳細') === '1行目\n2行目 <b>&' && dr.sections[6].rows.length === 1 && dr.sections[6].rows[0].label === '' && dr.sections[6].rows[0].text === '原因');
  t('下書き: 何も無い記録でも落ちない（空の欄は空・日付は枠だけ）', (function () { const e = C.cityDraft({}); return e.sections.length === 9 && /西暦 　　 年/.test(e.head) && e.sections[1].rows.every((r) => r.text === ''); })());
  t('まだの欄: 第1報の1〜6だけを名前で出す（7〜9 は数えない）', (function () {
    const m0 = C.cityMissing({}), m1 = C.cityMissing(data);
    return m0.indexOf('事故状況の程度') >= 0 && m0.indexOf('利用者の状況') >= 0 && m0.indexOf('事故の原因分析') < 0 && m1.indexOf('事故状況の程度') < 0 && m1.indexOf('発生の時刻') < 0 && m1.indexOf('利用者の状況') >= 0;
  })());

  /* Word の中身 */
  const files = C.docxFiles(dr);
  const doc = files.find((f) => f.name === 'word/document.xml').data;
  t('Word: 決まった3つのファイル', files.map((f) => f.name).join() === '[Content_Types].xml,_rels/.rels,word/document.xml');
  t('Word: 文字はエスケープ・改行は改行・XML に入れられない制御文字は捨てる', doc.indexOf('&lt;b&gt;&amp;') >= 0 && doc.indexOf('<b>&') < 0 && /1行目<\/w:t><\/w:r><w:r>.*?<w:br\/><w:t xml:space="preserve">2行目/.test(doc)
    && C.docxFiles(C.cityDraft({ data: { detail: 'a\u0001b\u000bc' } }))[2].data.indexOf('abc') >= 0);
  t('Word: 段落の設定は spacing を jc より前に置く（OOXML の並び・反証レビュー 2026-12-13）', doc.indexOf('<w:jc ') > 0 && !/<w:jc [^>]*\/><w:spacing/.test(doc) && /<w:spacing w:after="40"\/><w:jc w:val="center"\/>/.test(doc));
  t('下書き: 欄の名前は入力の画面と同じ定義から取る（OPTS の label・TEXT の名前）', (function () {
    const all = []; dr.sections.forEach((s) => s.rows.forEach((r) => all.push(r.label)));
    return ['severity', 'serviceKinds', 'place', 'kind', 'consult', 'diag'].every((k) => all.indexOf(C.OPTS[k].label) >= 0)
      && ['corpName', 'officeNo', 'detail', 'response', 'treatment', 'status', 'followup', 'diagName'].every((k) => all.indexOf(C.TEXT_LABEL[k]) >= 0);
  })());
  t('Word: A4 縦・表の列の幅は3つ・行の数は欄の数と同じ', /<w:pgSz w:w="11906" w:h="16838"\/>/.test(doc) && (doc.match(/<w:gridCol /g) || []).length === 3
    && (doc.match(/<w:tr>/g) || []).length === dr.sections.reduce((n, s) => n + s.rows.length, 0));
  t('Word: XML として読める（タグの開き閉じがそろう）', (function () {
    const stack = []; let ok = true;
    doc.replace(/<(\/?)(w:[a-zA-Z]+)([^>]*?)(\/?)>/g, (m, c, n, a, self) => { if (self) return m; if (!c) stack.push(n); else if (stack.pop() !== n) ok = false; return m; });
    return ok && stack.length === 0;
  })());
  t('Word: ファイルの名前に氏名を入れない（発生日と報告区分だけ）', C.docxName({ data, kind: 'first' }) === '事故報告書_下書き_2026-12-10_第1報.docx' && C.docxName({ data: {}, kind: 'nth', no: 3 }) === '事故報告書_下書き_発生日なし_第3報.docx' && C.docxName({ data, kind: 'final' }).indexOf('花子') < 0);
  t('Word: 共通の ZIP の部品で .docx にでき、Python の zipfile で開ける', (function () {
    const vm = require('vm'); const ctx = { TextEncoder, Uint8Array, Uint32Array, DataView, ArrayBuffer, Date, Error }; ctx.window = ctx;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'su-export.js'), 'utf8'), ctx);
    const z = ctx.SUExport.zip(files);
    const tmp = path.join(require('os').tmpdir(), 'acc-docx-' + process.pid + '.docx');
    fs.writeFileSync(tmp, Buffer.from(z));
    try {
      const out = require('child_process').execFileSync('python3', ['-I', '-c', 'import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nprint(z.testzip() is None, ",".join(z.namelist()), "試験 花子" in z.read("word/document.xml").decode("utf-8"))', tmp]).toString().trim();
      return out === 'True [Content_Types].xml,_rels/.rels,word/document.xml True';
    } finally { try { fs.unlinkSync(tmp); } catch (e) { /* 片付けだけ */ } }
  })());

  /* 期限の材料の鎖とメニューの控え */
  const rows = [
    { id: 'a1', resident_id: 'r1', occurred_on: '2026-12-10', report_kind: 'first', severity: ['admit'] },
    { id: 'b1', resident_id: 'r2', occurred_on: '2026-12-11', report_kind: 'first', kind: ['fall'] },
    { id: 'c1', resident_id: 'r3', occurred_on: '2026-12-01', report_kind: 'first', kind: ['fall'], updated_at: '1' },
    { id: 'c2', resident_id: 'r3', occurred_on: '2026-12-01', report_kind: 'nth', report_no: 2, prev_id: 'c1', consult: ['ambulance'], cancelled_at: '2026-12-02T00:00:00Z' },
    { id: 'd1', resident_id: 'r4', occurred_on: '2026-12-02', report_kind: 'first', diag: ['fracture'], sent: true, submit_date: '2026-12-03' }
  ];
  const ch = C.chainsOf(rows, '2026-12-13');
  const cOf = (id) => ch.find((c) => c.rowIds.indexOf(id) >= 0);
  t('鎖: 市への報告の理由を持つ（取り消した報告は数えない）', cOf('a1').city.join() === '入院' && cOf('b1').city.length === 0 && cOf('c1').city.length === 0 && cOf('d1').city.join() === '骨折');
  const w = C.watchList(ch, { firstDays: 5, finalDays: 30 }, '2026-12-13');
  const md = JSON.parse(C.menuDue(w, '2026-12-13', ch));
  t('控え: c1 は市への報告が要る事故の第1報の期限だけ（出した事故・要らない事故は入れない・due の内数）', JSON.stringify(md.c1) === JSON.stringify(['2026-12-15']) && md.due.indexOf('2026-12-15') >= 0 && md.due.length === 4);
  t('控え: 氏名・番号・理由の語は入れない', (function () { const s = C.menuDue(w, '2026-12-13', ch); return s.indexOf('r1') < 0 && s.indexOf('入院') < 0 && s.indexOf('a1') < 0; })());
}

/* 19. 市へ出した記録と出し遅れ（2026-12-16・本人指示）: 出した日・方法・受付の控えの形・確かめ・続報で戻す・鎖の出した日・出し遅れ・控えの c2・期間のまとめ */
group('19. 市へ出した記録と出し遅れ');
{
  const TD = '2026-12-16';
  t('形: 出した日・方法・受付の控えは KEYS にあり、空で始まる', ['sentOn', 'sentHow', 'sentNote'].every((k) => C.KEYS.indexOf(k) >= 0) && (function () { const b = C.blankData(); return b.sentOn === '' && b.sentHow === '' && b.sentNote === ''; })());
  t('形: 崩れた値は空（日付の形・知らない方法・文字でない控え）・控えは60字まで・制御文字は空白', (function () {
    const a = C.normData({ sentOn: '2026/12/01', sentHow: 'pigeon', sentNote: 12 }), b = C.normData({ sentOn: '2026-12-01', sentHow: 'fax', sentNote: 'あ'.repeat(70) }), c = C.normData({ sentNote: '受付\n番号\u0000A' });
    return a.sentOn === '' && a.sentHow === '' && a.sentNote === '' && b.sentOn === '2026-12-01' && b.sentHow === 'fax' && b.sentNote.length === 60 && c.sentNote === '受付 番号 A';
  })());
  t('方法の選択肢（窓口・郵送・メール・FAX・電子申請・電話・その他）', C.SENT_HOW.map((o) => o.label).join() === '窓口,郵送,メール,FAX,電子申請,電話,その他' && C.sentHowLabel('online') === '電子申請' && C.sentHowLabel('x') === '');
  const rep = (d) => ({ resident_id: 'R9001', report_kind: 'first', submit_date: '2026-12-10', data: Object.assign(C.blankData(), d) });
  t('確かめ: 印を付けたのに出した日が無い・今日より後なら止める・印が無ければ止めない', C.checkReport(rep({ sent: true }), TD).some((x) => /市へ出した日を入れてください/.test(x))
    && C.checkReport(rep({ sent: true, sentOn: '2026-12-17' }), TD).some((x) => /今日より後/.test(x))
    && C.checkReport(rep({ sent: true, sentOn: '2026-12-16' }), TD).length === 0 && C.checkReport(rep({ sent: false }), TD).length === 0);
  t('確かめ: 出した日が発生日より前なら止める（発生日ちょうどは通す）', C.checkReport(rep({ occurDate: '2026-12-01', sent: true, sentOn: '2025-12-05' }), TD).some((x) => /発生日より前/.test(x))
    && C.checkReport(rep({ occurDate: '2026-12-01', sent: true, sentOn: '2026-12-01' }), TD).length === 0);
  t('前の報告（印ありで出した日なし）は、開いた時に提出日を出した日として補い、直して保存しても止めない・変更ありにしない', (function () {
    const row = { id: '7', resident_id: 'R9001', report_kind: 'final', submit_date: '2026-11-01', data: { sent: true } };
    const a = C.fromRow(row), b = C.fromRow(row), c = C.fromRow(Object.assign({}, row, { data: { sent: false } })), d = C.fromRow(Object.assign({}, row, { submit_date: null }));
    return a.data.sentOn === '2026-11-01' && C.sameReport(a, b) && C.checkReport(a, TD).every((x) => !/市へ出した日/.test(x)) && c.data.sentOn === '' && d.data.sentOn === '';
  })());
  t('確かめ: 受付の控えは60字まで', C.checkReport(rep({ sentNote: 'あ'.repeat(61) }), TD).some((x) => /受付の控えは 60 字まで/.test(x)));
  t('紙・別紙・未記入の数には出さない（受付の控えの文が紙に出ない）', (function () {
    const d = Object.assign(C.blankData(), { sent: true, sentOn: '2026-12-10', sentHow: 'window', sentNote: '受付ZZ123' });
    const html = C.paperHtml({ data: d, kind: 'first', no: '', submit: '2026-12-10', fac: null, over: {} });
    return html.indexOf('受付ZZ123') < 0 && JSON.stringify(C.missing(d)) === JSON.stringify(C.missing(Object.assign(C.blankData(), { sent: false })));
  })());
  t('続報を写す時は出した記録を空に戻す', (function () {
    const f = C.followUp({ id: '9', resident_id: 'R9001', report_kind: 'first', submit_date: '2026-12-10', data: { sent: true, sentOn: '2026-12-10', sentHow: 'fax', sentNote: '受付1' } }, 'final', TD);
    return f.data.sent === false && f.data.sentOn === '' && f.data.sentHow === '' && f.data.sentNote === '';
  })());

  /* 鎖の出した日（出した日の記録があればそれ・無い前の報告だけ提出日） */
  const R = (id, o) => Object.assign({ id, resident_id: 'R9001', occurred_on: '2026-12-01', report_kind: 'first', report_no: null, submit_date: null, prev_id: null, updated_at: '2026-12-01T10:00:00Z', severity: ['admit'] }, o);
  t('出した日: sentOn があればそれ（提出日より先）・無ければ提出日・今日より後は出していない', (function () {
    const a = C.chainsOf([R('a', { sent: true, sentOn: '2026-12-04', submit_date: '2026-12-02' })], TD)[0];
    const b = C.chainsOf([R('b', { sent: true, submit_date: '2026-12-03' })], TD)[0];
    const c = C.chainsOf([R('c', { data: { sent: true, sentOn: '2026-12-05' }, submit_date: '2026-12-01' })], TD)[0];
    const d = C.chainsOf([R('d', { sent: true, sentOn: '2026-12-20', submit_date: '2026-12-01' })], TD)[0];
    return a.firstSentOn === '2026-12-04' && a.firstDone && b.firstSentOn === '2026-12-03' && c.firstSentOn === '2026-12-05' && d.firstSentOn === '' && !d.firstDone;
  })());
  t('出した日: 第1報はどの区分でも最初に出した日・最終報告は最終報告を出した日・取り消した報告は数えない', (function () {
    const c = C.chainsOf([R('f1', { sent: true, sentOn: '2026-12-05' }), R('f2', { prev_id: 'f1', report_kind: 'nth', report_no: 2, sent: true, sentOn: '2026-12-03', cancelled_at: '2026-12-04T00:00:00Z' }),
      R('f3', { prev_id: 'f1', report_kind: 'final', sent: true, sentOn: '2026-12-12' })], TD)[0];
    return c.firstSentOn === '2026-12-05' && c.finalSentOn === '2026-12-12' && c.finalDone;
  })());

  /* 出し遅れ（第1報 5日・最終報告 30日・期限の日ちょうどは遅れでない） */
  const DL = { firstDays: 5, finalDays: 30 };
  const one = (rows, dl, td) => C.cityLate(C.chainsOf(rows, td || TD)[0], dl === undefined ? DL : dl, td || TD);
  t('出し遅れ: 期限の日ちょうどに出したら遅れでない・翌日なら遅れ', !one([R('x', { sent: true, sentOn: '2026-12-06' })]).firstLate && one([R('x', { sent: true, sentOn: '2026-12-07' })]).firstLate);
  t('出し遅れ: まだ出していない時は今日が期限より後なら遅れ（今日が期限の日なら遅れでない）', one([R('x')], DL, '2026-12-07').firstOver && one([R('x')], DL, '2026-12-07').late
    && !one([R('x')], DL, '2026-12-06').firstOver && !one([R('x')], DL, '2026-12-06').late);
  t('出し遅れ: 最終報告は日数がある時だけ（無ければ null）・まだ出していない事故は期限を過ぎたら finalOver', (function () {
    const a = one([R('x', { sent: true, sentOn: '2026-12-03' })], DL, '2027-01-01'), b = one([R('x', { sent: true, sentOn: '2026-12-03' })], { firstDays: 5, finalDays: null }, '2027-01-01');
    return a.finalOver && a.late && !a.firstLate && a.finalDue === '2026-12-31' && b.finalLate === null && !b.late && !b.finalOver;
  })());
  t('出し遅れ: 市への報告が要らない事故・発生日の無い事故・期限が無い時は数えない（null）', one([R('x', { severity: [], kind: ['fall'] })]) === null
    && one([R('x', { occurred_on: null })]) === null && one([R('x')], null) === null);

  /* メニューの控えの c2（最終報告の期限・第1報を出していない事故も入れる・出した事故は入れない） */
  const rows = [R('m1', { occurred_on: '2026-11-01' }), R('m2', { occurred_on: '2026-11-05', sent: true, sentOn: '2026-11-06' }),
    R('m3', { occurred_on: '2026-11-10', sent: true, sentOn: '2026-11-11' }), R('m4', { prev_id: 'm3', report_kind: 'final', occurred_on: '2026-11-10', sent: true, sentOn: '2026-12-01' }),
    R('m5', { occurred_on: '2026-11-12', severity: [], kind: ['fall'] })];
  const ch = C.chainsOf(rows, TD);
  const md = JSON.parse(C.menuDue(C.watchList(ch, DL, TD), TD, ch, DL));
  t('控え: c2 は市への報告が要り最終報告を出していない事故の最終報告の期限だけ', JSON.stringify(md.c2) === JSON.stringify(['2026-12-01', '2026-12-05']));
  t('控え: 最終報告の日数が無い・期限を渡さない時は c2 を書かない', JSON.parse(C.menuDue(C.watchList(ch, { firstDays: 5, finalDays: null }, TD), TD, ch, { firstDays: 5, finalDays: null })).c2 === undefined
    && JSON.parse(C.menuDue(C.watchList(ch, DL, TD), TD, ch)).c2 === undefined);
  t('控え: c2 に氏名・番号を入れない', (function () { const s = C.menuDue(C.watchList(ch, DL, TD), TD, ch, DL); return s.indexOf('R9001') < 0 && s.indexOf('m1') < 0; })());

  /* 期間のまとめの「市への報告 n件・出し遅れ n件」 */
  const pr = [R('p1', { occurred_on: '2026-10-03', sent: true, sentOn: '2026-10-05', updated_at: '1' }), R('p1f', { prev_id: 'p1', report_kind: 'final', occurred_on: '2026-10-03', sent: true, sentOn: '2026-10-20' }),
    R('p2', { occurred_on: '2026-11-01', sent: true, sentOn: '2026-11-09' }),
    R('p3', { occurred_on: '2026-12-01' }),
    R('p4', { occurred_on: '2026-11-15', severity: [], kind: ['fall'] }),
    R('p5', { occurred_on: '2026-08-01', sent: true, sentOn: '2026-08-02' })];
  const pc = C.chainsOf(pr, TD);
  const ps = C.periodStats(pc, '2026-10', '2026-12', { today: TD, dl: DL });
  /* p1: 期限内に第1報・最終報告 → 遅れでない。p2: 第1報が4日遅れ → 遅れ。p3: 12/06 を過ぎてもまだ → 遅れ。p4: 要らない。p5: 前の期間・最終報告の期限 8/31 を過ぎてもまだ → 遅れ */
  t('期間のまとめ: 市への報告が要る事故の数と出し遅れの数（今の期間・前の期間）', ps.city.cur.n === 3 && ps.city.cur.late === 2 && ps.city.prev.n === 1 && ps.city.prev.late === 1, ps.city);
  const ph = C.periodHtml(ps);
  t('期間のまとめ: 要点の1行に「市への報告 n件・出し遅れ n件」と表', /<span class="ap-pt">市への報告 3件・出し遅れ 2件<\/span>/.test(ph) && /市への報告が要る事故<\/th><td class="as-n">3<\/td><td class="as-n">1<\/td>/.test(ph)
    && /うち出し遅れ<\/th><td class="as-n">2<\/td><td class="as-n">1<\/td>/.test(ph) && /市への報告の出し遅れ：/.test(ph));
  const pn = C.periodHtml(C.periodStats(pc, '2026-10', '2026-12', { today: TD }));
  t('期間のまとめ: 施設情報に期限が無い時は出し遅れを「—」にして断る', /市への報告 3件・出し遅れ —/.test(pn) && /出し遅れは数えていません/.test(pn));
  const pcap = C.periodHtml(C.periodStats(C.chainsOf(pr.filter((r) => r.id === 'p3'), TD), '2026-10', '2026-12', { today: TD, dl: DL, cap: 5000 }));
  t('期間のまとめ: 読み切れていない期間は市への報告も「—」', /市への報告 —・出し遅れ —/.test(pcap));
  t('期間のまとめ: 氏名・番号・受付の控えは出さない', ph.indexOf('R9001') < 0 && JSON.stringify(ps.city).indexOf('R9001') < 0);
}

/* 20. 再発防止策の効き目（2026-12-18・本人指示）: 始めた日から3か月の同じ方の同じ種類の事故を前の3か月と比べる・見直す策・控えの mEff・期間のまとめ */
group('20. 再発防止策の効き目');
{
  const TD = '2026-12-18';
  const R = (id, o) => Object.assign({ id, resident_id: 'RA', resident_name: '架空乃 一郎', occurred_on: '2026-06-10', report_kind: 'first', report_no: null, submit_date: null, prev_id: null,
    updated_at: '2026-06-10T00:00:00Z', cancelled_at: null, kind: ['fall'], place: ['room1'] }, o);
  const M = (o) => Object.assign({ text: '架空の策', owner: '架空担当', due: '2026-07-01', doneOn: '', reviewedOn: '', review: '', effOn: '' }, o);
  t('日付の月ずらし: 同じ日・無い日は月末・年をまたぐ', C.addMonthsDay('2026-01-31', 1) === '2026-02-28' && C.addMonthsDay('2024-11-30', 3) === '2025-02-28'
    && C.addMonthsDay('2026-05-31', -3) === '2026-02-28' && C.addMonthsDay('2026-07-01', 3) === '2026-10-01' && C.addMonthsDay('x', 3) === '');
  const rows = [
    /* A: 6/10 の転倒で策（7/1 に始めた）。前の3か月＝4/1〜6/30（決めた事故＋5/1 の転倒＝2件）・後の3か月＝7/1〜9/30（7/1・9/30 の転倒＝2件）→ 変わらない */
    R('a0', { occurred_on: '2026-05-01' }),
    R('a1', {}), R('a1f', { prev_id: 'a1', report_kind: 'final', measures: [M({ doneOn: '2026-07-01' })] }),
    R('a2', { occurred_on: '2026-07-01' }), R('a3', { occurred_on: '2026-09-30' }),
    R('a4', { occurred_on: '2026-10-01' }),                                  /* 判定の日ちょうど＝後の3か月の外 */
    R('a5', { occurred_on: '2026-08-01', kind: ['pica'] }),                   /* 別の種類は数えない */
    R('a6', { occurred_on: '2026-08-02', kind: ['other'] }),                  /* その他は数えない */
    R('a7', { occurred_on: '2026-08-03', cancelled_at: '2026-08-04T00:00:00Z' }),   /* 取り消した報告は数えない */
    R('x1', { resident_id: 'RX', resident_name: '架空乃 他人', occurred_on: '2026-08-05' }),   /* 別の方は数えない */
    /* B: 7/5 の転倒で策（7/10 に始めた）・その後は無し → 減った */
    R('b1', { resident_id: 'RB', resident_name: '架空乃 二郎', occurred_on: '2026-07-05', report_kind: 'final', measures: [M({ doneOn: '2026-07-10' }), M({ text: '実施していない策', doneOn: '' })] }),
    /* C: 11/1 に始めた → まだ */
    R('c1', { resident_id: 'RC', resident_name: '架空乃 三郎', occurred_on: '2026-10-20', report_kind: 'final', measures: [M({ doneOn: '2026-11-01' })] }),
    /* D: 6/15 に始めた・7/1 にもう1件 → 1 対 1 で変わらない。判定の日 9/15 の後に委員会で見直した日 10/1 → 見直さなくてよい */
    R('d1', { resident_id: 'RD', resident_name: '架空乃 四郎', occurred_on: '2026-06-01', report_kind: 'final', measures: [M({ doneOn: '2026-06-15', effOn: '2026-10-01' })] }),
    R('d2', { resident_id: 'RD', resident_name: '架空乃 四郎', occurred_on: '2026-07-01' }),
    /* E: 決めた事故の種別がその他だけ → 数えられない */
    R('e1', { resident_id: 'RE', resident_name: '架空乃 五郎', occurred_on: '2026-06-01', kind: ['other'], report_kind: 'final', measures: [M({ doneOn: '2026-06-02' })] }),
    /* F: 4/1 に始めた・前 1 件・後 2 件 → 増えた。見直した日 5/1 は判定の日 7/1 より前 → 見直す */
    R('f1', { resident_id: 'RF', resident_name: '架空乃 六郎', occurred_on: '2026-03-20', kind: ['choke'], report_kind: 'final', measures: [M({ doneOn: '2026-04-01', reviewedOn: '2026-05-01' })] }),
    R('f2', { resident_id: 'RF', resident_name: '架空乃 六郎', occurred_on: '2026-05-10', kind: ['choke', 'fall'] }),
    R('f3', { resident_id: 'RF', resident_name: '架空乃 六郎', occurred_on: '2026-06-30', kind: ['choke'] })
  ];
  const ch = C.chainsOf(rows, TD);
  const ef = C.measureEffect(ch, TD);
  const of = (root) => ef.filter((x) => x.rootId === root);
  const A = of('a1')[0], B = of('b1'), Cc = of('c1')[0], D = of('d1')[0], E = of('e1')[0], F = of('f1')[0];
  t('A: 前2件（決めた事故を含む）・後2件（始めた日を含み判定の日を含まない・別の種類・その他・取り消し・別の方は数えない）→ 変わらない・見直す',
    A && A.before === 2 && A.after === 2 && A.state === 'same' && A.review === true && A.start === '2026-07-01' && A.from === '2026-04-01' && A.judgeOn === '2026-10-01', A);
  t('B: 後0件 → 減った・見直さない／実施していない策は数えない', B.length === 1 && B[0].state === 'down' && B[0].before === 1 && B[0].after === 0 && B[0].review === false, B);
  t('C: 3か月たっていない策は「まだ」で比べない', Cc && Cc.state === 'wait' && Cc.before === null && Cc.review === false, Cc);
  t('D: 判定の日の後に委員会で見直した日がある策は見直す一覧に入れない', D && D.state === 'same' && D.review === false, D);
  {
    /* 反証レビュー 2026-12-18 の指摘2: 1か月後の見直しの「見直した日」が判定の日の後でも、委員会で見直した日が無ければ消えない */
    const g = C.measureEffect(C.chainsOf([R('g1', { resident_id: 'RG', occurred_on: '2026-06-01', report_kind: 'final', measures: [M({ doneOn: '2026-06-15', reviewedOn: '2026-10-01' })] }),
      R('g2', { resident_id: 'RG', occurred_on: '2026-07-01' })], TD), TD)[0];
    t('1か月後の見直しの日だけでは見直す策から消えない（委員会で見直した日だけで消す）', g && g.state === 'same' && g.review === true, g);
    /* 指摘1: 前から続けている策（実施した日が決めた事故の発生日より前）は、決めた事故を後の3か月に数える */
    const h = C.measureEffect(C.chainsOf([R('h0', { resident_id: 'RH', occurred_on: '2026-06-01' }),
      R('h1', { resident_id: 'RH', occurred_on: '2026-08-01', report_kind: 'final', measures: [M({ doneOn: '2026-07-01' })] })], TD), TD)[0];
    t('実施した日より後に起きた決めた事故は後の3か月に数える（効かなかった策を減ったにしない）', h && h.before === 1 && h.after === 1 && h.state === 'same' && h.review === true, h);
    const h2 = C.measureEffect(C.chainsOf([R('h3', { resident_id: 'RH', occurred_on: '2026-11-01', report_kind: 'final', measures: [M({ doneOn: '2026-07-01' })] })], TD), TD)[0];
    t('判定の日以後に起きた決めた事故の策は数えられない（0件→0件を見直す策に出さない）', h2 && h2.state === 'na' && h2.review === false, h2);
    const h4 = C.measureEffect(C.chainsOf([R('h4', { resident_id: 'RH', occurred_on: '2026-10-01', report_kind: 'final', measures: [M({ doneOn: '2026-07-01' })] })], TD), TD)[0];
    t('判定の日ちょうどに起きた決めた事故の策も数えられない', h4 && h4.state === 'na', h4);
    /* 指摘3: 3か月たっていない策は、番号が無くても「まだ」（期間のまとめの数えられない策に入れない） */
    const w = C.measureEffect(C.chainsOf([R('w1', { resident_id: '', occurred_on: '2026-12-01', report_kind: 'final', measures: [M({ doneOn: '2026-12-10' })] })], TD), TD)[0];
    t('3か月たっていない策は番号が無くても「まだ」', w && w.state === 'wait', w);
  }
  t('E: 決めた事故の種別がその他だけの策は数えられない', E && E.state === 'na' && E.review === false, E);
  t('F: 後が前より多い → 増えた・判定の日より前の見直しでは消えない', F && F.state === 'up' && F.before === 1 && F.after === 2 && F.review === true, F);
  t('並び: 判定の日の新しい順', ef.map((x) => x.judgeOn).join() === ef.map((x) => x.judgeOn).slice().sort().reverse().join());
  t('今日が無い・鎖が無い時は空', C.measureEffect(ch, '').length === 0 && C.measureEffect(null, TD).length === 0);
  const capEf = C.measureEffect(C.chainsOf(rows.filter((r) => r.id !== 'f1' && r.id !== 'f2' && r.id !== 'f3' && r.id !== 'a0' && r.id !== 'e1' && r.id !== 'd1' && r.id !== 'd2'), TD), TD, { cap: 5000 });
  t('上限に当たり、読んだいちばん古い発生日が前の期間の始まり以後なら「読み切れていない」', capEf.find((x) => x.rootId === 'a1').state === 'unread' && capEf.find((x) => x.rootId === 'a1').review === false);
  t('方の番号が無い鎖は数えられない', C.measureEffect(C.chainsOf([R('n1', { resident_id: '', report_kind: 'final', measures: [M({ doneOn: '2026-06-15' })] })], TD), TD)[0].state === 'na');

  /* メニューの控え mEff */
  const s = C.menuDue([], TD, ch, null);
  const md = JSON.parse(s);
  t('控え: mEff は見直す策の判定の日だけ（早い順）', JSON.stringify(md.mEff) === JSON.stringify(['2026-07-01', '2026-10-01']), md.mEff);
  t('控え: 氏名・番号・策の文・担当を入れない', s.indexOf('架空') < 0 && s.indexOf('RA') < 0 && s.indexOf('策') < 0);
  t('控え: 見直す策だけでも書く物がある（menuDueHas）', C.menuDueHas(JSON.stringify({ v: 1, at: TD, acc: true, due: [], open: 0, mDue: [], mRev: [], mEff: ['2026-10-01'] }))
    && !C.menuDueHas(JSON.stringify({ v: 1, at: TD, acc: true, due: [], open: 0, mDue: [], mRev: [], mEff: [] })));

  /* 期間のまとめ（10〜12月・前の期間＝7〜9月）: 今＝A 変わらない（10/1）・B 減った（10/10）／前＝D 変わらない（9/15）・F 増えた（7/1）・E 数えられない（9/2） */
  const ps = C.periodStats(ch, '2026-10', '2026-12', { today: TD });
  t('期間のまとめ: 判定の月で 減った・変わらない・増えた を数える', ps.effect.cur.down === 1 && ps.effect.cur.same === 1 && ps.effect.cur.up === 0
    && ps.effect.prev.down === 0 && ps.effect.prev.same === 1 && ps.effect.prev.up === 1 && ps.effect.prev.other === 1, ps.effect);
  const ph = C.periodHtml(ps);
  t('期間のまとめ: 要点の1行と「策の効き目」の表', /<span class="ap-pt">策の効き目 減った1・変わらない1・増えた0<\/span>/.test(ph)
    && /ap-eff/.test(ph) && /減った<\/th><td class="as-n">1<\/td><td class="as-n as-z">0<\/td>/.test(ph) && /増えた<\/th><td class="as-n as-z">0<\/td><td class="as-n">1<\/td>/.test(ph)
    && /ヒヤリハットは入居者を記録しないため数えていません/.test(ph));
  t('期間のまとめ: 氏名・策の文・担当を出さない', ph.indexOf('架空') < 0 && ph.indexOf('RA') < 0);
  const pcap = C.periodHtml(C.periodStats(ch, '2026-10', '2026-12', { today: TD, cap: 5000 }));
  t('期間のまとめ: 上限に当たった時は策の効き目も「—」', /策の効き目 減った—・変わらない—・増えた—/.test(pcap));
  t('期間のまとめ: 今日が無い時は策の効き目を出さない', C.periodStats(ch, '2026-10', '2026-12', {}).effect === null);
}

say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
if (fail) process.exitCode = 1;
