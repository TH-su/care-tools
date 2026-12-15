/* 設備・修繕の記録の純関数（equip-calc.js）の試験（2026-11-03 新設・本人の決定 2026-11-03）
   実行: node check/unit/equip_calc_test.js
   守ること: 場所の鍵・次回予定日・期限の判定・基準日の代わり・日付の順の逆転・年度の境・費用の合計と取り消しの除外・
            増やした項目の値の確かめ（共通 DB と同じ規則）・CSV（BOM・CRLF・引用符・増やした項目の列）・エスケープ・UI 状態の復元・
            メニューの札の件数と「法定」の印（2026-11-13）
   ★データはすべて架空（業者「架空設備」・部屋 101 など）。出力に console を使わない。 */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'equip-calc.js'));

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }

group('1. 場所の鍵');
t('居室の箱は room:部屋番号', C.placeKeyOf({ r: 1, c: 1, rs: 1, cs: 1, room: '101' }) === 'room:101');
t('名前の箱は area:名前', C.placeKeyOf({ r: 2, c: 1, t: '厨房' }) === 'area:厨房');
t('その他の場所は place:id', C.placeKeyOf({ id: 'p-1', name: '駐車場', kind: 'facility' }) === 'place:p-1');
t('作れない時は空', C.placeKeyOf({ r: 1, c: 1 }) === '' && C.placeKeyOf(null) === '');
t('場所の名前: 居室・名前の箱・その他の場所・見つからない場所', C.placeLabel('room:101') === '101' && C.placeLabel('area:厨房') === '厨房'
  && C.placeLabel('place:p-1', [{ id: 'p-1', name: '駐車場' }]) === '駐車場' && C.placeLabel('place:zz', []) === '（見つからない場所）');
t('事業所の種類: 居室と名前の箱は施設・その他の場所は場所の kind', C.placeKind('room:101') === 'facility' && C.placeKind('area:厨房') === 'facility' && C.placeKind('place:p-2', [{ id: 'p-2', kind: 'visit' }]) === 'visit');

group('1b. 名前の箱の鍵は階つき（2026-11-03・別の階の同じ名前の箱を分ける）');
{
  const box = { r: 3, c: 1, t: 'トイレ' };
  t('(a) 同じ t の箱でも階が違えば鍵が違う（area:f1:トイレ ≠ area:f2:トイレ）', C.placeKeyOf(box, 'f1') === 'area:f1:トイレ' && C.placeKeyOf(box, 'f2') === 'area:f2:トイレ' && C.placeKeyOf(box, 'f1') !== C.placeKeyOf(box, 'f2'));
  t('(a) 名前の前後の空白は落とす・居室は階を付けない（部屋番号は施設で一意）', C.placeKeyOf({ t: ' 浴室1 ' }, 'f1') === 'area:f1:浴室1' && C.placeKeyOf({ room: '201' }, 'f2') === 'room:201' && C.placeKeyOf({ id: 'p-1' }, 'f1') === 'place:p-1');
  t('(b) 階キーが無い時は area:名前', C.placeKeyOf(box) === 'area:トイレ' && C.placeKeyOf(box, undefined) === 'area:トイレ' && C.placeKeyOf(box, null) === 'area:トイレ' && C.placeKeyOf(box, '') === 'area:トイレ');
  t('(b) 階キーの形が違う時は area:名前（記号・コロン・21文字・数値・オブジェクト）', ['f:1', 'f 1', '1階', 'a'.repeat(21), '<x>'].every((k) => C.placeKeyOf(box, k) === 'area:トイレ') && C.placeKeyOf(box, 1) === 'area:トイレ' && C.placeKeyOf(box, {}) === 'area:トイレ');
  t('(b) 階キーは英数字・_・- の 1〜20 文字なら使う', C.placeKeyOf(box, 'B1_x-2') === 'area:B1_x-2:トイレ' && C.placeKeyOf(box, 'a'.repeat(20)) === 'area:' + 'a'.repeat(20) + ':トイレ');
  const plan = { f1: { title: '本館 1階', cells: [] }, f2: { title: '２階', cells: [] }, b1: { title: '別館', cells: [] } };
  t('(c) 新しい形: area:f1:浴室1 → 「浴室1（1階）」（階の名前は floorLabel）', C.placeLabel('area:f1:浴室1', [], plan) === '浴室1（1階）' && C.placeLabel('area:f2:トイレ', [], plan) === 'トイレ（2階）' && C.placeLabel('area:b1:倉庫', [], plan) === '倉庫（別館）');
  t('(c) 古い形: area:浴室 → 「浴室」（plan があっても無くても）', C.placeLabel('area:浴室', [], plan) === '浴室' && C.placeLabel('area:浴室') === '浴室');
  t('(c) plan が無い・その階が無い時: 「浴室1（f1）」', C.placeLabel('area:f1:浴室1') === '浴室1（f1）' && C.placeLabel('area:f1:浴室1', [], null) === '浴室1（f1）' && C.placeLabel('area:f9:浴室1', [], plan) === '浴室1（f9）');
  t('(c) 名前にコロンがあっても最初の区切りだけを階として読む', C.placeLabel('area:f1:A:B', [], plan) === 'A:B（1階）' && C.placeLabel('area:浴室：東') === '浴室：東');
  t('(c) 居室・その他の場所は今まで通り', C.placeLabel('room:101', [], plan) === '101' && C.placeLabel('place:p-1', [{ id: 'p-1', name: '駐車場' }], plan) === '駐車場');
  t('(c) 階つきの名前の箱も施設の場所', C.placeKind('area:f1:浴室1') === 'facility');
  const r = C.restoreUiState({ filter: JSON.stringify({ place: 'area:f1:浴室1' }) }, { floors: ['f1'] });
  t('絞り込みの場所: 階つきの鍵も復元で通す・古い鍵も通す', r.filter.place === 'area:f1:浴室1' && C.restoreUiState({ filter: JSON.stringify({ place: 'area:浴室' }) }, {}).filter.place === 'area:浴室');
  t('絞り込みの場所: 知らない形は既定（空）へ', C.restoreUiState({ filter: JSON.stringify({ place: 'zone:f1:x' }) }, {}).filter.place === '' && C.restoreUiState({ filter: JSON.stringify({ place: 'area:f1:\u0001' }) }, {}).filter.place === '');
  const csv = C.buildCsv([{ id: 'e1', place_key: 'area:f2:トイレ', etype: 'repair', handled_on: '2026-05-01', amount: 0 }], { plan });
  t('CSV の場所の列も「トイレ（2階）」', csv.split('\r\n')[1].split(',')[6] === 'トイレ（2階）', csv);
}

group('2. 次回予定日');
t('次回予定日: 2026-04-15 + 6か月 = 2026-10-15', C.nextDueDate('2026-04-15', 6) === '2026-10-15');
t('次回予定日: 年をまたぐ（2026-11-30 + 3か月 = 2027-02-28・月末に丸める）', C.nextDueDate('2026-11-30', 3) === '2027-02-28', C.nextDueDate('2026-11-30', 3));
t('次回予定日: うるう年の月末（2027-08-31 + 6か月 = 2028-02-29）', C.nextDueDate('2027-08-31', 6) === '2028-02-29');
t('次回予定日: 12か月・24か月', C.nextDueDate('2026-01-10', 12) === '2027-01-10' && C.nextDueDate('2026-01-10', 24) === '2028-01-10');
t('次回予定日: 周期が 0・負・小数・空・日付が無い時は空', ['', 0, -1, 1.5, 'x'].every((m) => C.nextDueDate('2026-01-10', m) === '') && C.nextDueDate('', 6) === '' && C.nextDueDate('2026-02-30', 1) === '');

group('3. 期限の判定（期限切れ・30日以内・それ以外）');
const TODAY = '2026-11-03';
t('期限の判定（期限切れ・30日以内・それ以外）: 期限切れ（昨日）', C.dueStatus('2026-11-02', TODAY) === 'overdue');
t('期限の判定: 30日以内（今日・30日後）', C.dueStatus('2026-11-03', TODAY) === 'soon' && C.dueStatus('2026-12-03', TODAY) === 'soon');
t('期限の判定: それ以外（31日後）', C.dueStatus('2026-12-04', TODAY) === 'ok');
t('期限の判定: 日付が無い・形が違う時は空', C.dueStatus('', TODAY) === '' && C.dueStatus('2026/12/01', TODAY) === '');

group('4. 対応日なし時の代わり（done_on→found_on→全て無し）');
t('対応日なし時の代わり（done_on→found_on→全て無し）: 対応日がある時は対応日', C.effectiveDate({ found_on: '2026-04-01', handled_on: '2026-04-05', done_on: '2026-04-09' }) === '2026-04-05');
t('対応日なし時の代わり: 完了日（done_on）', C.effectiveDate({ found_on: '2026-04-01', done_on: '2026-04-09' }) === '2026-04-09');
t('対応日なし時の代わり: 完了日も無ければ故障日（found_on）', C.effectiveDate({ found_on: '2026-04-01', requested_on: '2026-04-02' }) === '2026-04-01');
t('対応日なし時の代わり: 全て無し（依頼日だけ）なら空', C.effectiveDate({ requested_on: '2026-04-02' }) === '' && C.effectiveDate({}) === '');

group('5. 日付の順の逆転の知らせ');
t('日付の順の逆転の知らせ: 順どおりなら知らせ無し', C.dateOrderWarnings({ found_on: '2026-04-01', requested_on: '2026-04-02', handled_on: '2026-04-05', done_on: '2026-04-05' }).length === 0);
const w1 = C.dateOrderWarnings({ found_on: '2026-04-10', done_on: '2026-04-01' });
t('日付の順の逆転の知らせ: 完了日が故障日より前', w1.length === 1 && /完了日/.test(w1[0]) && /故障日/.test(w1[0]), w1);
const w2 = C.dateOrderWarnings({ found_on: '2026-04-01', requested_on: '2026-04-09', handled_on: '2026-04-05' });
t('日付の順の逆転の知らせ: 対応日が依頼日より前（空の欄は比べない）', w2.length === 1 && /対応日/.test(w2[0]) && /依頼日/.test(w2[0]), w2);
t('日付の順の逆転の知らせ: 全部空なら知らせ無し', C.dateOrderWarnings({}).length === 0);

group('6. 年度の境（3月31日と4月1日）');
t('年度の境: 2027-03-31 は 2026年度', C.fiscalYearOf('2027-03-31') === 2026);
t('年度の境: 2027-04-01 は 2027年度', C.fiscalYearOf('2027-04-01') === 2027);
t('年度の境: 2026-04-01 は 2026年度・2026-03-31 は 2025年度', C.fiscalYearOf('2026-04-01') === 2026 && C.fiscalYearOf('2026-03-31') === 2025);
t('年度: 日付でなければ null', C.fiscalYearOf('') === null && C.fiscalYearOf('2026-13-01') === null);

group('7. 費用の合計・取り消しの除外');
const ASSETS = [{ id: 'a1', kind: 'facility', name: '架空エアコン', place_key: 'room:101' }, { id: 'a2', kind: 'daycare', name: '架空冷蔵庫', place_key: 'place:p-d' }];
const PLACES = [{ id: 'p-d', kind: 'daycare', name: 'デイの台所' }, { id: 'p-v', kind: 'visit', name: '訪問の車' }];
const EVS = [
  { id: 'e1', asset_id: 'a1', place_key: 'room:101', etype: 'repair', handled_on: '2026-04-01', amount: 11000, vendor_id: 'v1' },
  { id: 'e2', asset_id: 'a1', place_key: 'room:101', etype: 'cleaning', done_on: '2027-03-31', amount: 5500, vendor_id: 'v1' },
  { id: 'e3', asset_id: 'a2', place_key: 'place:p-d', etype: 'repair', found_on: '2026-05-01', amount: 3300, vendor_id: 'v2' },
  { id: 'e4', asset_id: null, place_key: 'place:p-v', etype: 'inspection', handled_on: '2026-06-01', amount: 2200, vendor_id: null },
  { id: 'e5', asset_id: 'a1', place_key: 'room:101', etype: 'repair', handled_on: '2026-07-01', amount: 99999, vendor_id: 'v1', cancelled_at: '2026-07-02T00:00:00Z' },
  { id: 'e6', asset_id: 'a1', place_key: 'room:101', etype: 'other', handled_on: '2026-03-31', amount: 700, vendor_id: 'v1' },
  { id: 'e7', asset_id: null, place_key: 'area:厨房', etype: 'repair', requested_on: '2026-05-05', amount: 800 },
  { id: 'e8', asset_id: null, place_key: 'area:厨房', etype: 'repair', amount: 1000, cancelled_at: '2026-05-06T00:00:00Z' }
];
const S = C.summarize(EVS, 2026, { assets: ASSETS, places: PLACES });
t('費用の合計: 2026年度は 4件・22000円（3月31日と4月1日の境・取り消し・日付なしを除く）', S.total.count === 4 && S.total.amount === 11000 + 5500 + 3300 + 2200, S.total);
t('費用の合計: 事業所ごと（施設・通所・訪問）', S.by_office.facility.amount === 16500 && S.by_office.daycare.amount === 3300 && S.by_office.visit.amount === 2200, S.by_office);
t('費用の合計: 種類ごと・業者ごと（業者なしは空の鍵）', S.by_kind.repair.amount === 14300 && S.by_kind.cleaning.amount === 5500 && S.by_vendor.v1.amount === 16500 && S.by_vendor[''].amount === 2200, { k: S.by_kind, v: S.by_vendor });
t('取り消しの除外: 取り消した記録（99999円）は合計に入らない', !Object.values(S.by_kind).some((x) => x.amount >= 99999) && S.total.amount < 99999);
t('日付なし: 基準日の無い記録は別に数える（取り消しは除く）', S.undated.count === 1 && S.undated.amount === 800, S.undated);
t('費用の合計: 2025年度には 3月31日の 700円だけ', C.summarize(EVS, 2025, { assets: ASSETS, places: PLACES }).total.amount === 700);
t('費用の合計: 金額が負・数でない値は 0 円として数える（DB は保存の時に断る）', C.summarize([{ handled_on: '2026-05-01', amount: -5 }, { handled_on: '2026-05-01', amount: 'x' }], 2026).total.amount === 0);

group('8. 予定（取り消しの除外を含む）');
const SA = [
  { id: 'a1', status: 'active', cycle_months: 6, bought_on: '2026-01-10', next_due: null },
  { id: 'a2', status: 'active', next_due: '2026-11-20' },
  { id: 'a3', status: 'retired', next_due: '2026-11-04' },
  { id: 'a4', status: 'repairing', cycle_months: 12 }
];
const SE = [
  { id: 'x1', asset_id: 'a2', handled_on: '2026-10-01', next_due: '2027-04-01' },
  { id: 'x2', asset_id: 'a2', handled_on: '2026-10-20', next_due: '2026-10-30', cancelled_at: '2026-10-21T00:00:00Z' },
  { id: 'x3', asset_id: null, place_key: 'area:厨房', handled_on: '2026-09-01', next_due: '2026-12-01' }
];
const SC = C.schedule(SA, SE, TODAY);
t('予定: 周期と購入日から出す（a1 は 2026-07-10＝期限切れ）', SC.some((x) => x.asset_id === 'a1' && x.due === '2026-07-10' && x.status === 'overdue'), SC);
t('取り消しの除外: 予定は取り消した記録の次回予定日を使わない（a2 は 2027-04-01）', SC.some((x) => x.asset_id === 'a2' && x.due === '2027-04-01' && x.status === 'ok'), SC);
t('予定: 廃棄の設備は出さない・日付を出せない設備は出さない', !SC.some((x) => x.asset_id === 'a3' || x.asset_id === 'a4'));
t('予定: 設備に付かない記録の次回予定日も出す（30日以内）', SC.some((x) => x.event_id === 'x3' && x.status === 'soon'));
t('予定: 日付の早い順', SC.map((x) => x.due).join() === SC.map((x) => x.due).slice().sort().join());

group('9. 時系列の並び');
const SO = C.sortEvents([{ id: 'n1', created_at: '2026-05-01T00:00:00Z' }, { id: 'd1', handled_on: '2026-04-01' }, { id: 'd2', found_on: '2026-06-01' }, { id: 'n2', created_at: '2026-06-01T00:00:00Z' }]);
t('時系列: 基準日の新しい順・日付なしは後ろで作った時刻の新しい順', SO.map((x) => x.id).join() === 'd2,d1,n2,n1', SO.map((x) => x.id));

group('10. 増やした項目の値の確かめ（date・number・select・text 500字・未知の鍵）');
const F = [
  { id: 'f-date', target: 'event', name: '見積受領日', ftype: 'date', sort: 1 },
  { id: 'f-num', target: 'event', name: '見積額', ftype: 'number', sort: 2 },
  { id: 'f-sel', target: 'event', name: '緊急度', ftype: 'select', options: ['高', '中', '低'], sort: 3 },
  { id: 'f-txt', target: 'event', name: '見積番号', ftype: 'text', sort: 4 },
  { id: 'f-off', target: 'event', name: '旧の印', ftype: 'text', sort: 5, disabled: true },
  { id: 'f-asset', target: 'asset', name: '資産番号', ftype: 'text', sort: 1 }
];
const ok1 = C.validateExtra({ 'f-date': '2026-04-03', 'f-num': '12000', 'f-sel': '高', 'f-txt': 'A-1' }, F, 'event', {});
t('増やした項目の値の確かめ（date・number・select・text 500字・未知の鍵）: 正しい値は通り、数は数にする', ok1.ok && ok1.value['f-num'] === 12000 && ok1.value['f-date'] === '2026-04-03', ok1);
t('増やした項目 date: YYYY-MM-DD でない・暦に無い日は断る', !C.validateExtra({ 'f-date': '2026/04/03' }, F, 'event', {}).ok && !C.validateExtra({ 'f-date': '2026-02-30' }, F, 'event', {}).ok);
t('増やした項目 number: 数でない・無限は断る', !C.validateExtra({ 'f-num': 'abc' }, F, 'event', {}).ok && !C.validateExtra({ 'f-num': Infinity }, F, 'event', {}).ok);
t('増やした項目 select: 選択肢に無い語は断る', !C.validateExtra({ 'f-sel': '最高' }, F, 'event', {}).ok);
t('増やした項目 text 500字: 500字は通り 501字は断る', C.validateExtra({ 'f-txt': 'あ'.repeat(500) }, F, 'event', {}).ok && !C.validateExtra({ 'f-txt': 'あ'.repeat(501) }, F, 'event', {}).ok);
const unk = C.validateExtra({ 'f-zzz': 'x' }, F, 'event', {});
t('増やした項目 未知の鍵: 定義に無い鍵は断り、鍵の名前を出す', !unk.ok && unk.errors[0].key === 'f-zzz' && /f-zzz/.test(unk.errors[0].msg), unk);
t('増やした項目: 付け先の違う項目（設備向けを記録に）は断る', !C.validateExtra({ 'f-asset': 'x' }, F, 'event', {}).ok);
t('増やした項目: 使わない項目への新しい値は断る', !C.validateExtra({ 'f-off': '新しい' }, F, 'event', {}).ok && !C.validateExtra({ 'f-off': '新しい' }, F, 'event', { 'f-off': '古い' }).ok);
const keep = C.validateExtra({ 'f-txt': 'B-2' }, F, 'event', { 'f-off': '古い', 'f-txt': 'A-1' });
t('増やした項目: 使わない項目の今の値は、鍵ごと省いても残す', keep.ok && keep.value['f-off'] === '古い' && keep.value['f-txt'] === 'B-2', keep);
t('増やした項目: 使わない項目に今と同じ値を送れば通る', C.validateExtra({ 'f-off': '古い' }, F, 'event', { 'f-off': '古い' }).ok);
t('増やした項目: 今の保存値と同じ値は確かめ直さない（選択肢から外した語のままでも保存し直せる・共通 DB と同じ）', C.validateExtra({ 'f-sel': '最高' }, F, 'event', { 'f-sel': '最高' }).ok);
t('増やした項目: 空の値は鍵ごと落とす', JSON.stringify(C.validateExtra({ 'f-txt': '  ', 'f-num': '' }, F, 'event', {}).value) === '{}');
t('項目の定義: 名前 1〜20字・同じ付け先で重ねない・選択肢 1〜30個', C.validateField({ target: 'event', name: '見積受領日', ftype: 'date' }, F).length === 1
  && C.validateField({ target: 'asset', name: '見積受領日', ftype: 'date' }, F).length === 0 && C.validateField({ target: 'event', name: 'あ'.repeat(21), ftype: 'text' }, []).length === 1
  && C.validateField({ target: 'event', name: '区分', ftype: 'select', options: [] }, []).length === 1 && C.validateField({ target: 'event', name: '区分', ftype: 'select', options: ['a'] }, []).length === 0);
t('金額: 0 以上の整数だけ（負・小数・文字は断る・全角とカンマは読む）', C.parseAmount('12,000').value === 12000 && C.parseAmount('１２０').value === 120 && !C.parseAmount('-1').ok && !C.parseAmount('1.5').ok && !C.parseAmount('abc').ok && C.parseAmount('').value === 0);

group('11. CSV（引用符と改行・増やした項目の列）');
const csv = C.buildCsv([
  { id: 'e1', asset_id: 'a1', place_key: 'room:101', etype: 'repair', found_on: '2026-04-01', requested_on: '2026-04-02', handled_on: '2026-04-05', done_on: '2026-04-06', amount: 11000, vendor_id: 'v1', body: '「室外機」の音, 大きい\n2行目 "引用"', extra: { 'f-date': '2026-04-03', 'f-off': '古い' } },
  { id: 'e2', asset_id: null, place_key: 'area:厨房', etype: 'cleaning', amount: 0, body: '', cancelled_at: '2026-05-01T00:00:00Z', extra: {} }
], { assets: ASSETS, vendors: [{ id: 'v1', name: '架空設備' }], places: PLACES, fields: F, officeName: (k) => ({ facility: '施設の名前', daycare: '通所の名前', visit: '訪問の名前' }[k] || '') });
t('CSV: 先頭に BOM', csv.charCodeAt(0) === 0xFEFF);
t('CSV: 行の区切りは CRLF（中身の改行は引用符の中に残る）', csv.split('\r\n').length === 4 && /2行目/.test(csv.split('\r\n')[1]), csv.split('\r\n').length);
const head = csv.slice(1).split('\r\n')[0].split(',');
t('CSV: 固定の列（基準日〜取り消し）が先に並ぶ', head.slice(0, 13).join() === C.CSV_FIXED.join(), head);
t('CSV に増やした項目の列が出る（使わない項目は値がある時だけ・値の無い項目も使う項目なら出す）', head.slice(13).join() === '見積受領日,見積額,緊急度,見積番号,旧の印', head.slice(13));
t('CSV の引用符と改行: カンマ・改行・" を含む値は "…" で囲み " を2つにする', csv.indexOf('"「室外機」の音, 大きい\n2行目 ""引用"""') > 0);
const r2 = csv.split('\r\n')[2].split(',');
t('CSV: 取り消した記録は「取り消し」の列に印・日付なしの基準日は空', r2[12] === '取り消し' && r2[0] === '', r2);
t('CSV: 事業所・場所・設備・種類・業者・金額の値', /^2026-04-05,2026-04-01,2026-04-02,2026-04-05,2026-04-06,施設の名前,101,架空エアコン,修理,架空設備,11000,/.test(csv.slice(1).split('\r\n')[1]), csv.slice(1).split('\r\n')[1]);

const inj = C.buildCsv([{ id: 'e9', place_key: 'room:101', etype: 'repair', handled_on: '2026-04-05', amount: 5000, vendor_id: 'v9', body: '=HYPERLINK("http://x")', extra: {} }],
  { assets: [], vendors: [{ id: 'v9', name: '+架空業者' }], places: [], fields: [], officeName: () => '' }).slice(1).split('\r\n')[1];
t('CSV の数式よけ: = + - @ で始まる文字は先頭に \' を付け、金額（数）はそのまま', /,'\+架空業者,5000,/.test(inj) && /"'=HYPERLINK\(""http:\/\/x""\)"/.test(inj), inj);

group('12. エスケープ');
const BAD = '<img src=x onerror=alert(1)>"\'&';
t('<img onerror> がエスケープされる', C.esc(BAD) === '&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;' && !/[<>"']/.test(C.esc(BAD)));
t('エスケープ: null・数も文字にする', C.esc(null) === '' && C.esc(0) === '0');

group('13. UI 状態の復元のホワイトリスト（未知値は既定へ）');
const FL = { floors: ['f1', 'f2'] };
const r = C.restoreUiState({ tab: 'cost', floor: 'f2', filter: JSON.stringify({ etype: 'repair', kind: 'daycare', place: 'room:101', vendor: 'v-1', fy: '2026' }) }, FL);
t('UI 状態の復元: 既知の値はそのまま戻す', r.tab === 'cost' && r.floor === 'f2' && r.filter.etype === 'repair' && r.filter.kind === 'daycare' && r.filter.place === 'room:101' && r.filter.vendor === 'v-1' && r.filter.fy === '2026', r);
const bad = C.restoreUiState({ tab: '<script>', floor: 'f9', filter: JSON.stringify({ etype: 'x', kind: 'office', place: 'javascript:1', vendor: '<b>', fy: '1999' }) }, FL);
t('UI 状態の復元のホワイトリスト（未知値は既定へ）: タブ・階・絞り込み', bad.tab === 'map' && bad.floor === 'f1' && JSON.stringify(bad.filter) === JSON.stringify(C.FILTER_DEF), bad);
t('UI 状態の復元: 壊れた控え（JSON でない・空）でも既定で起動する', C.restoreUiState({ filter: '{壊れ' }, FL).tab === 'map' && C.restoreUiState(null, null).floor === '' && C.restoreUiState(undefined).filter.fy === '');

group('14. 固定の表');
t('設備の種類は 10 種（空調〜その他）', C.CATEGORIES.map((x) => x.label).join() === '空調,厨房,PC・通信,家具・寝具,水回り,電気・照明,消防・防災,建物,車両,その他');
t('対応の種類は 7 種（購入〜その他）', C.EVENT_TYPES.map((x) => x.label).join() === '購入,修理,清掃,点検,交換,廃棄,その他');
/* 2026-12-12 に「年間の計画」（plan）を予定の次に足したので 7→8 に改めた（本人指示） */
t('タブは 8 つ（図面・設備・対応の記録・予定・年間の計画・費用・業者・項目の設定）', C.TABS.join() === 'map,assets,events,sched,plan,cost,vendors,fields');

group('15. 探す（上部の検索1つ・U2）');
{
  const ctx = {
    vendors: [{ id: 'v1', name: '架空設備' }],
    fields: [{ id: 'fa1', target: 'asset', name: '資産番号', ftype: 'text' }, { id: 'fa2', target: 'asset', name: '購入日2', ftype: 'date' },
      { id: 'fd2', target: 'event', name: '緊急度', ftype: 'select', options: ['高', '低'] }],
    assets: [{ id: 'a1', name: '架空エアコン', maker: 'カクウ電機', model: 'AC-100', serial: 'SN-77', vendor_id: 'v1', extra: { fa1: 'K-001', fa2: '2026-01-01' } }],
    events: [{ id: 'e1', asset_id: 'a1', body: '架空の部品交換', vendor_id: null, extra: { fd2: '高' } }, { id: 'e2', asset_id: null, body: '駐車場の線引き', extra: {} }]
  };
  const A = ctx.assets[0];
  t('空の検索語は全部に合う（空白だけも）', C.matchAsset(A, '', ctx) && C.matchAsset(A, '  　', ctx) && C.matchQuery([], null));
  t('設備: 名前・メーカー・型番・製造番号・業者名・増やした項目（文字）で合う', ['エアコン', 'カクウ', 'ac-100', 'SN-77', '架空設備', 'K-001'].every((q) => C.matchAsset(A, q, ctx)));
  t('設備: 合わない語・日付の項目の値では合わない', !C.matchAsset(A, '冷蔵庫', ctx) && !C.matchAsset(A, '2026-01-01', ctx));
  t('全角・半角と大文字・小文字をそろえる（ＡＣ－１００ → ac-100）', C.matchAsset(A, 'ＡＣ－１００', ctx) && C.matchAsset(A, 'sn-77', ctx));
  t('語どうしは AND（全角の空白でも区切る）', C.matchAsset(A, 'エアコン　K-001', ctx) && !C.matchAsset(A, 'エアコン 冷蔵庫', ctx));
  t('記録: 内容・選択肢の値・付いている設備の名前と型番で合う', C.matchEvent(ctx.events[0], '部品', ctx) && C.matchEvent(ctx.events[0], '高', ctx) && C.matchEvent(ctx.events[0], 'AC-100', ctx) && C.matchEvent(ctx.events[0], '架空エアコン', ctx));
  t('記録: 設備に付かない記録は設備の語では合わない', C.matchEvent(ctx.events[1], '駐車場', ctx) && !C.matchEvent(ctx.events[1], 'エアコン', ctx));
  t('予定の行: 設備の行は設備で、記録の行は記録で照らす・見つからない行は合わない', C.matchSchedule({ asset_id: 'a1' }, 'SN-77', ctx) && C.matchSchedule({ asset_id: null, event_id: 'e2' }, '線引き', ctx)
    && !C.matchSchedule({ asset_id: null, event_id: 'e2' }, 'SN-77', ctx) && !C.matchSchedule({ asset_id: 'zz' }, 'SN', ctx) && C.matchSchedule({ asset_id: 'zz' }, '', ctx));
  t('検索語は 10 語・1語 100 字まで', C.queryTerms('a b c d e f g h i j k l').length === 10 && C.queryTerms('x'.repeat(150))[0].length === 100);
}

group('16. 図面の印・階の名前（U3）');
{
  const assets = [
    { id: 'a1', place_key: 'room:101', status: 'active', next_due: '2026-10-01' },
    { id: 'a2', place_key: 'room:101', status: 'repairing' },
    { id: 'a3', place_key: 'room:102', status: 'retired', next_due: '2026-01-01' },
    { id: 'a4', place_key: 'room:103', status: 'active', next_due: '2026-12-31' }
  ];
  const ev = [{ id: 'e9', asset_id: null, place_key: 'area:厨房', next_due: '2026-10-30', handled_on: '2026-04-01' }];
  const m = C.placeMarks(assets, ev, '2026-11-03');
  t('101: 設備2・期限切れあり・修理中あり', m['room:101'] && m['room:101'].count === 2 && m['room:101'].overdue === true && m['room:101'].repairing === true, m['room:101']);
  t('102: 廃棄だけは数えず印も付けない（鍵ごと無い）', !('room:102' in m), m['room:102']);
  t('103: 期限が先なら期限切れの印なし', m['room:103'] && m['room:103'].count === 1 && m['room:103'].overdue === false && m['room:103'].repairing === false);
  t('設備に付かない記録の期限切れも場所に印を付ける（厨房・設備0）', m['area:厨房'] && m['area:厨房'].count === 0 && m['area:厨房'].overdue === true);
  {
    const as2 = [{ id: 'b1', place_key: 'area:f1:トイレ', status: 'repairing' }];
    const ev2 = [{ id: 'e10', asset_id: null, place_key: 'area:f1:トイレ', next_due: '2026-10-30', handled_on: '2026-04-01' }];
    const m2 = C.placeMarks(as2, ev2, '2026-11-03');
    t('(d) 1階のトイレの設備・記録は 1階のトイレだけに数える', JSON.stringify(m2['area:f1:トイレ']) === JSON.stringify({ count: 1, overdue: true, repairing: true }), m2);
    t('(d) 2階のトイレ・階なしのトイレには印を付けない', m2['area:f2:トイレ'] === undefined && m2['area:トイレ'] === undefined && JSON.stringify(Object.keys(m2)) === JSON.stringify(['area:f1:トイレ']), Object.keys(m2));
  }
  t('階の名前: title から「N階」を抜く・全角の数字もそろえる', C.floorLabel('1階', 'f1') === '1階' && C.floorLabel('本館 2階（居室）', 'f2') === '2階' && C.floorLabel('３階', 'f3') === '3階');
  t('階の名前: 抜けなければ title のまま・title が無ければ鍵', C.floorLabel('別館', 'b1') === '別館' && C.floorLabel('', 'f9') === 'f9' && C.floorLabel(null, 'f9') === 'f9');
}

group('17. 設備のカルテ（U7）');
{
  t('あと何日: 先は正・今日は 0・過ぎたら負・年をまたぐ', C.daysUntil('2026-11-10', '2026-11-03') === 7 && C.daysUntil('2026-11-03', '2026-11-03') === 0 && C.daysUntil('2026-10-31', '2026-11-03') === -3 && C.daysUntil('2027-01-01', '2026-12-31') === 1);
  t('あと何日: 日付でなければ null', C.daysUntil('', '2026-11-03') === null && C.daysUntil('2026-02-30', '2026-11-03') === null && C.daysUntil(null) === null);
  const evs = [
    { id: 'e1', asset_id: 'a1', handled_on: '2026-05-03', amount: 11000 },
    { id: 'e2', asset_id: 'a1', handled_on: '2026-08-01', amount: 5000, cancelled_at: '2026-08-02T00:00:00Z' },
    { id: 'e3', asset_id: 'a1', handled_on: '2026-09-01', amount: 2200 },
    { id: 'e4', asset_id: 'a2', handled_on: '2026-09-02', amount: 99999 }
  ];
  const h = C.assetHistory({ id: 'a1' }, evs);
  t('その設備の記録だけを新しい順に（取り消しも印のために含む）', h.events.map((e) => e.id).join() === 'e3,e2,e1', h.events.map((e) => e.id));
  t('累計費用は取り消しを除く（11000 + 2200 = 13200・2件）', h.total.amount === 13200 && h.total.count === 2, h.total);
  t('設備が無い・記録が無い時は空', C.assetHistory(null, evs).events.length === 0 && C.assetHistory({ id: 'zz' }, null).total.amount === 0);
}

group('メニューの札の件数と「法定」の印（2026-11-13 代表者の指示・日付は固定）');
{
  const D = '2026-11-13';
  const F = [
    { id: 'fl', target: 'asset', name: '法定点検', ftype: 'select', options: ['法定', '任意'], disabled: false },
    { id: 'fo', target: 'asset', name: '古い印', ftype: 'select', options: ['法定'], disabled: true },
    { id: 'ft', target: 'asset', name: 'メモ', ftype: 'text', disabled: false },
    { id: 'fe', target: 'event', name: '区分', ftype: 'select', options: ['法定'], disabled: false }
  ];
  t('法定: 設備に付ける選択肢の項目で「法定」を選んだ設備だけ', C.LEGAL_VALUE === '法定' && C.isLegalAsset({ extra: { fl: '法定' } }, F) === true);
  t('法定: 「任意」・文字の項目の「法定」・使わない項目の値・付け先が記録の項目・印なしは法定にしない',
    C.isLegalAsset({ extra: { fl: '任意' } }, F) === false && C.isLegalAsset({ extra: { ft: '法定' } }, F) === false
    && C.isLegalAsset({ extra: { fo: '法定' } }, F) === false && C.isLegalAsset({ extra: { fe: '法定' } }, F) === false
    && C.isLegalAsset({ extra: {} }, F) === false && C.isLegalAsset({}, F) === false && C.isLegalAsset(null, F) === false && C.isLegalAsset({ extra: { fl: '法定' } }, null) === false);
  t('法定: 選択肢から「法定」を外した項目に前の値が残っていても法定にしない（設定の画面の判定とそろえる）',
    C.isLegalAsset({ extra: { fx: '法定' } }, [{ id: 'fx', target: 'asset', name: '法定点検', ftype: 'select', options: ['任意'], disabled: false }]) === false
    && C.isLegalAsset({ extra: { fx: '法定' } }, [{ id: 'fx', target: 'asset', name: '法定点検', ftype: 'select', disabled: false }]) === false);
  const A = [
    { id: 'a1', status: 'active', next_due: '2026-11-01', extra: { fl: '法定' } },          // 期限切れ・法定
    { id: 'a2', status: 'active', next_due: '2026-11-12', extra: { fl: '任意' } },          // 期限切れ（法定でない）
    { id: 'a3', status: 'repairing', next_due: '2026-11-13', extra: { fl: '法定' } },       // 今日＝30日以内
    { id: 'a4', status: 'active', next_due: '2026-12-13', extra: {} },                     // 30日目＝30日以内
    { id: 'a5', status: 'active', next_due: '2026-12-14', extra: { fl: '法定' } },          // 31日目＝数えない
    { id: 'a6', status: 'retired', next_due: '2026-01-01', extra: { fl: '法定' } },         // 廃棄は数えない
    { id: 'a7', status: 'active', cycle_months: 6, bought_on: '2026-04-10', extra: { fl: '法定' } }  // 周期から 2026-10-10＝期限切れ・法定
  ];
  const E = [
    { id: 'x1', asset_id: null, next_due: '2026-10-01' },                                 // 設備に付かない予定の期限切れ（法定にはできない）
    { id: 'x2', asset_id: 'a2', handled_on: '2026-11-10', next_due: '2027-05-10' },       // a2 の新しい記録で期限が先へ
    { id: 'x3', asset_id: null, next_due: '2026-11-20', cancelled_at: '2026-11-05T00:00:00Z' }   // 取り消しは数えない
  ];
  const m = C.menuDueSummary(A, E, F, D);
  t('件数: 期限切れ3（a1・a7・設備に付かない予定）・30日以内2（a3・a4）・法定の期限切れ2（a1・a7）',
    JSON.stringify(m) === JSON.stringify({ v: 1, at: D, eq: true, overdue: 3, soon: 2, legal: 2, find: 0, findOver: 0, fdue: [] }), m);
  t('件数と数えた日・直す期限の日付だけ（設備名・場所・番号は入れない）', Object.keys(m).sort().join() === 'at,eq,fdue,find,findOver,legal,overdue,soon,v' && m.fdue.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)));
  t('予定の一覧（schedule）の期限の判定と同じ数', (() => { const sc = C.schedule(A, E, D); return sc.filter((x) => x.status === 'overdue').length === m.overdue && sc.filter((x) => x.status === 'soon').length === m.soon; })());
  t('使わないにした法定の項目の値は法定に数えない', C.menuDueSummary([{ id: 'b1', status: 'active', next_due: '2026-11-01', extra: { fo: '法定' } }], [], F, D).legal === 0);
  t('設備が無い時は全部0件', JSON.stringify(C.menuDueSummary([], [], F, D)) === JSON.stringify({ v: 1, at: D, eq: true, overdue: 0, soon: 0, legal: 0, find: 0, findOver: 0, fdue: [] }));
  t('今日の日付が 年-月-日 でなければ null（実際の今日に落とさない）', C.menuDueSummary(A, E, F, '') === null && C.menuDueSummary(A, E, F, '2026-02-30') === null && C.menuDueSummary(A, E, F) === null);
  t('壊れた入力でも落ちない', JSON.stringify(C.menuDueSummary(null, null, null, D)) === JSON.stringify({ v: 1, at: D, eq: true, overdue: 0, soon: 0, legal: 0, find: 0, findOver: 0, fdue: [] }));
}

group('添付の判定・縮める大きさ・一覧の数・いまの状況（2026-12-06 本人指示）');
{
  const P = (f) => C.fileUploadPlan(f);
  t('PDF は 10MB までそのまま・超えたら断る（理由つき）', P({ type: 'application/pdf', size: 10485760 }).action === 'keep' && P({ type: 'application/pdf', size: 10485761 }).action === 'reject' && /10MB/.test(P({ type: 'application/pdf', size: 10485761 }).reason));
  t('JPEG・PNG は 3MB までそのまま・超えたら縮める', P({ type: 'image/jpeg', size: 3145728 }).action === 'keep' && P({ type: 'image/png', size: 3145729 }).action === 'shrink');
  t('HEIC・WebP など置き場が受けない写真は縮めて JPEG にする（種類が空でも拡張子で決める）', P({ type: 'image/heic', size: 100 }).action === 'shrink' && P({ name: 'IMG_0001.HEIC', type: '', size: 100 }).action === 'shrink' && P({ name: 'a.webp', size: 1 }).type === 'image/webp');
  t('写真でも PDF でもない・空のファイルは断る', P({ type: 'application/zip', size: 10 }).action === 'reject' && P({ type: 'image/jpeg', size: 0 }).action === 'reject' && P(null).action === 'reject');
  t('image/jpg・image/pjpeg は JPEG とみなす', C.fileTypeOf({ type: 'image/jpg' }) === 'image/jpeg' && C.fileTypeOf({ type: 'image/pjpeg' }) === 'image/jpeg');
  t('縮めた大きさ: 長い辺を 2560 に・比を保つ・小さい物は大きくしない', JSON.stringify(C.shrinkSize(4032, 3024, 2560)) === '{"w":2560,"h":1920}' && JSON.stringify(C.shrinkSize(3024, 4032, 2560)) === '{"w":1920,"h":2560}' && JSON.stringify(C.shrinkSize(800, 600, 2560)) === '{"w":800,"h":600}' && C.shrinkSize(0, 5) === null);
  t('縮めた名前は拡張子を .jpg に（制御文字を除く・空なら「写真」）', C.jpegName('IMG_1.HEIC') === 'IMG_1.jpg' && C.jpegName('a\u0001b.png') === 'ab.jpg' && C.jpegName('') === '写真.jpg');
  t('大きさの表示（KB・MB）', C.sizeLabel(10) === '1KB' && C.sizeLabel(2048) === '2KB' && C.sizeLabel(1500000) === '1.4MB' && C.sizeLabel(0) === '0KB');
  t('記録ごとの添付の数（壊れた行は数えない）', JSON.stringify(C.fileCounts([{ event_id: 'e1' }, { event_id: 'e1' }, { event_id: 'e2' }, null, {}])) === '{"e1":2,"e2":1}' && JSON.stringify(C.fileCounts(null)) === '{}');
  const o = C.overview([{ id: 'a', status: 'repairing', next_due: '2026-10-01', place_key: 'room:1' }, { id: 'b', status: 'active', next_due: '2026-11-20', place_key: 'room:2' }, { id: 'c', status: 'retired', next_due: '2026-01-01', place_key: 'room:3' }],
    [{ id: 'e', amount: 500, handled_on: '2026-11-01', place_key: 'room:1' }, { id: 'f', amount: 900, handled_on: '2026-11-02', cancelled_at: '2026-11-02T00:00:00Z', place_key: 'room:1' }, { id: 'g', amount: 700, handled_on: '2026-03-31', place_key: 'room:1' }], '2026-11-03');
  t('いまの状況: 期限切れ1・30日以内1・修理中1・使っている2（廃棄を除く）・2026年度 500円1件（取り消し・前の年度を除く）', JSON.stringify(o) === JSON.stringify({ overdue: 1, soon: 1, repairing: 1, active: 2, fy: 2026, fyAmount: 500, fyCount: 1 }), o);
}

group('添付の保管期間（2026-12-08 本人指示）');
{
  t('保管年数: 1〜30 の整数だけ（全角の数字も読む・空は決めない・ほかは null）', C.keepYearsOf(5) === 5 && C.keepYearsOf('３0') === 30 && C.keepYearsOf('') === '' && C.keepYearsOf(null) === ''
    && C.keepYearsOf(0) === null && C.keepYearsOf(31) === null && C.keepYearsOf('2.5') === null && C.keepYearsOf('五') === null && C.keepYearsOf(' 7 ') === 7);
  const K = '00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-0000000e9005/00000000-0000-4000-8000-0000000e9006.pdf';
  const ok = { id: 'f1', rev: 1, name: '架空.pdf', size: 10, mime: 'application/pdf', object_key: K, asset_id: 'a1', asset_name: '架空エアコン', retired_on: '2020-04-01', until: '2025-04-01' };
  const r = C.retainRows({ ok: true, years: 5, files: [ok, Object.assign({}, ok, { id: 'f2', object_key: '../x.pdf' }), Object.assign({}, ok, { id: 'f3', until: 'x' }), null], undated: 2 });
  t('一覧: 形の合う行だけ出し、置き場の名前の違う行・日付の無い行は数だけ（bad）', r && r.years === 5 && r.files.length === 1 && r.files[0].id === 'f1' && r.bad === 3 && r.undated === 2, r);
  t('一覧: 年数を決めていない答えは years が空', JSON.stringify(C.retainRows({ ok: true, years: null, files: [], undated: 0 })) === JSON.stringify({ years: '', files: [], bad: 0, undated: 0, total: 0 }));
  const r2 = C.retainRows({ ok: true, years: 5, files: [Object.assign({}, ok, { added_on: '2024-01-02' }), Object.assign({}, ok, { id: 'f9', added_on: 'x' })], undated: 0, total: 700 });
  t('一覧: 付けた日 added_on は日付の時だけ（違えば空）・全部の数 total は一覧より多い時だけ使う', r2 && r2.files[0].added_on === '2024-01-02' && r2.files[1].added_on === '' && r2.total === 700, r2);
  t('一覧: total が無い・一覧より少ない時は一覧の数（形の違う行を含む）', r.total === 4 && C.retainRows({ ok: true, years: 5, files: [ok], undated: 0, total: 0 }).total === 1);
  t('一覧: 答えの形が違えば null（ok でない・files が無い・年数が範囲外）', C.retainRows(null) === null && C.retainRows({ ok: false }) === null && C.retainRows({ ok: true }) === null && C.retainRows({ ok: true, years: 99, files: [] }) === null);
}

group('年間の計画と耐用年数（2026-12-12 本人指示）');
{
  t('年数: 1〜100 の整数だけ（全角も読む・空は決めない・ほかは null）', C.lifeYearsOf(13) === 13 && C.lifeYearsOf('１００') === 100 && C.lifeYearsOf('') === '' && C.lifeYearsOf(null) === ''
    && C.lifeYearsOf(0) === null && C.lifeYearsOf(101) === null && C.lifeYearsOf('2.5') === null && C.lifeYearsOf('十') === null && C.lifeYearsOf(' 8 ') === 8);
  const nl = C.normLife({ aircon: { years: 13, basis: '架空の資料' }, kitchen: { years: 0 }, Bad: { years: 5 }, water: { years: 2.5 }, it: 'x', furniture: { years: 8 }, newkind: { years: 3, basis: null } });
  t('答えの耐用年数: 形の合う種類だけ残す（年数 0・小数・大文字の種類・表でない物は捨てる・根拠が無ければ空・知らない種類も形が合えば残す）',
    JSON.stringify(nl) === JSON.stringify({ aircon: { years: 13, basis: '架空の資料' }, furniture: { years: 8, basis: '' }, newkind: { years: 3, basis: '' } }), nl);
  t('答えの耐用年数: 表でなければ空', JSON.stringify(C.normLife(null)) === '{}' && JSON.stringify(C.normLife([])) === '{}');
  const f1 = C.lifeFromForm([{ code: 'aircon', years: '13', basis: ' 架空の資料 第3版 ' }, { code: 'kitchen', years: '', basis: '' }, { code: 'water', years: '', basis: '根拠だけ' },
    { code: 'it', years: '101', basis: '' }, { code: 'fire', years: '8', basis: 'あ'.repeat(501) }], { newkind: { years: 3, basis: '' }, kitchen: { years: 9, basis: '' } });
  t('入力から保存する表: 空の種類は書かない（消す）・根拠だけ・範囲外・長すぎる根拠は断る・画面に無い種類は今の値を残す',
    JSON.stringify(f1.value) === JSON.stringify({ aircon: { years: 13, basis: '架空の資料 第3版' }, newkind: { years: 3, basis: '' } })
    && f1.errors.map((e) => e.code).join() === 'water,it,fire' && /根拠の資料だけは残せません/.test(f1.errors[0].msg), f1);
  t('月を足す: 月末は丸める・年をまたぐ・12 年分', C.addMonths('2026-01-31', 1) === '2026-02-28' && C.addMonths('2024-01-31', 1) === '2024-02-29'
    && C.addMonths('2026-11-15', 3) === '2027-02-15' && C.addMonths('2014-06-01', 144) === '2026-06-01' && C.addMonths('x', 1) === '' && C.addMonths('2026-01-01', 1.5) === '');
  t('更新の目安の日: 購入日＋耐用年数（購入日・年数が無ければ空）', C.renewDate({ category: 'aircon', bought_on: '2013-07-10' }, { aircon: { years: 13 } }) === '2026-07-10'
    && C.renewDate({ category: 'aircon' }, { aircon: { years: 13 } }) === '' && C.renewDate({ category: 'kitchen', bought_on: '2013-07-10' }, { aircon: { years: 13 } }) === '');

  /* 架空の設備と記録（今日 = 2026-11-03・2026年度 = 2026-04-01〜2027-03-31） */
  const A = [
    { id: 'p1', kind: 'facility', place_key: 'room:101', category: 'aircon', name: '架空エアコン', status: 'active', cycle_months: 6, bought_on: '2013-07-10', price: 120000 },
    { id: 'p2', kind: 'facility', place_key: 'area:f1:厨房', category: 'kitchen', name: '架空冷蔵庫', status: 'active', cycle_months: 3, bought_on: '2020-05-01', price: 300000 },
    { id: 'p3', kind: 'visit', place_key: 'place:x', category: 'vehicle', name: '架空の車', status: 'active', cycle_months: 12, next_due: '2027-01-20', bought_on: '2021-02-01', price: 1500000 },
    { id: 'p4', kind: 'facility', place_key: 'room:102', category: 'aircon', name: '架空古いエアコン', status: 'active', bought_on: '2010-04-01', price: 90000 },
    { id: 'p5', kind: 'facility', place_key: 'room:103', category: 'aircon', name: '架空廃棄', status: 'retired', bought_on: '2000-04-01', price: 1, cycle_months: 1 },
    { id: 'p6', kind: 'facility', place_key: 'room:104', category: 'aircon', name: '架空購入日なし', status: 'active' },
    { id: 'p7', kind: 'facility', place_key: 'room:105', category: 'water', name: '架空給湯器', status: 'repairing', next_due: '2026-02-10' },
    { id: 'p8', kind: 'facility', place_key: 'room:106', category: 'aircon', name: '架空年度末', status: 'active', bought_on: '2014-01-15', price: 80000 },
    { id: 'p9', kind: 'facility', place_key: 'room:107', category: 'aircon', name: '架空来年度', status: 'active', bought_on: '2014-09-01', price: 70000 },
    { id: 'p10', kind: 'facility', place_key: 'room:108', category: 'aircon', name: '架空まだ先', status: 'active', bought_on: '2015-04-01', price: 60000 },
  ];
  const E = [
    { id: 'e1', asset_id: 'p1', etype: 'inspection', handled_on: '2026-05-10', amount: 11000 },
    { id: 'e2', asset_id: 'p2', etype: 'cleaning', handled_on: '2026-09-01', amount: 5000 },
    { id: 'e3', asset_id: 'p2', etype: 'repair', handled_on: '2026-10-05', amount: 40000 },
    { id: 'e4', asset_id: 'p1', etype: 'repair', handled_on: '2025-08-01', amount: 60000 },
    { id: 'e5', asset_id: 'p4', etype: 'replace', done_on: '2026-03-15', amount: 12001 },
    { id: 'e6', asset_id: 'p1', etype: 'inspection', handled_on: '2026-06-01', amount: 99999, cancelled_at: '2026-06-02T00:00:00Z' },
    { id: 'e7', asset_id: null, place_key: 'area:f1:浴室1', kind: 'facility', etype: 'cleaning', handled_on: '2026-07-07', amount: 3000, next_due: '2026-12-01' },
    { id: 'e8', asset_id: 'p5', etype: 'repair', handled_on: '2026-04-20', amount: 7000 },
  ];
  const LIFE = { aircon: { years: 13, basis: '架空の資料' }, kitchen: { years: 8, basis: '' }, vehicle: { years: 6, basis: '架空の手引き' } };
  const P = C.annualPlan(A, E, 2026, { life: LIFE, today: '2026-11-03' });
  const m = (ym) => P.months.find((x) => x.ym === ym);
  const ids = (list) => list.map((x) => (x.asset_id || x.event_id) + '@' + (x.date || x.due)).join(',');
  t('年度: 4月〜翌3月の 12 か月', P.fy === 2026 && P.start === '2026-04-01' && P.end === '2027-03-31' && P.months.length === 12 && P.months[0].ym === '2026-04' && P.months[11].ym === '2027-03' && P.months[11].month === 3);
  t('点検の予定: 周期6か月の設備は最後の点検から 11/10・5/10 は年度外（11月に1つ）', ids(m('2026-11').plan) === 'p1@2026-11-10', m('2026-11').plan);
  t('点検の予定: 周期3か月の設備は最後の清掃（修理は数えない予定の起点＝いちばん新しい記録 10/5）から 1/5・4/5 は年度外', ids(m('2027-01').plan).split(',').includes('p2@2027-01-05') && m('2027-04') === undefined, P.months.map((x) => x.ym + ':' + ids(x.plan)));
  t('点検の予定: 設備の次回予定日だけの設備・場所の記録の次回予定日も出す', ids(m('2027-01').plan).includes('p3@2027-01-20') && ids(m('2026-12').plan) === 'e7@2026-12-01');
  t('点検の予定: 廃棄した設備・取り消した記録は数えない', !P.months.some((x) => x.plan.some((y) => y.asset_id === 'p5')) && !m('2026-06').done.some((y) => y.event_id === 'e6'));
  t('年度より前の予定日のまま（周期の無い設備）は carry に出し、月には置かない', ids(P.carry) === 'p7@2026-02-10' && !P.months.some((x) => x.plan.some((y) => y.asset_id === 'p7')));
  t('行った点検・清掃: 月ごと（修理は入れない）', ids(m('2026-05').done) === 'p1@2026-05-10' && ids(m('2026-09').done) === 'p2@2026-09-01' && m('2026-10').done.length === 0 && ids(m('2026-07').done) === 'e7@2026-07-07');
  t('実績: その月の取り消していない記録の合計（廃棄した設備の記録も数える）', m('2026-10').act === 40000 && m('2026-04').act === 7000 && m('2026-06').act === 0 && P.total.act === 11000 + 5000 + 40000 + 3000 + 7000 && P.total.actCount === 5);
  t('見込み（点検）: その設備のいちばん新しい点検・清掃の金額・金額の無い予定は noPrice', m('2026-11').estInspect === 11000 && m('2027-01').estInspect >= 5000 && m('2026-12').noPrice === 1 && m('2026-12').estInspect === 0, P.months.map((x) => x.ym + ':' + x.estInspect + '/' + x.noPrice));
  t('見込み（修理）: 前の年度の修理・交換の合計 72001 を 12 で割り、端数は3月', P.total.prevRepair === 72001 && m('2026-04').estRepair === 6000 && m('2027-03').estRepair === 6001 && P.months.reduce((s, x) => s + x.estRepair, 0) === 72001);
  const R = Object.fromEntries(P.renew.map((x) => [x.asset_id, x]));
  t('更新が近い設備: この年度（7/10 に目安・購入金額を7月の見込みへ）・過ぎた（over）・来年度（next）', R.p1 && R.p1.status === 'this' && R.p1.until === '2026-07-10' && m('2026-07').estRenew === 120000
    && R.p4 && R.p4.status === 'over' && R.p4.until === '2023-04-01' && R.p9 && R.p9.status === 'next' && R.p9.until === '2027-09-01' && !R.p10, P.renew);
  t('更新が近い設備: 年度末の目安（2027-01-15 は今年度）・遠い設備（冷蔵庫 2028 は出さない・車 2027-02 は今年度）', R.p8.status === 'this' && R.p3 && R.p3.status === 'this' && R.p3.until === '2027-02-01' && !R.p2, P.renew);
  t('更新が近い設備: 根拠の資料と年数を持つ・目安の早い順・廃棄は出さない', R.p1.basis === '架空の資料' && R.p1.years === 13 && P.renew[0].asset_id === 'p4' && !R.p5);
  t('更新を過ぎた設備の購入金額は月に置かず overPrice に', P.total.overPrice === 90000 && P.total.estRenew === 120000 + 80000 + 1500000);
  t('購入日の無い設備は noBought・耐用年数を決めていない種類（使っている設備のある分）は noLife', P.noBought === 1 && P.noLife.join() === 'water', P.noLife);
  t('合計: 見込み = 点検＋更新＋修理', P.total.est === P.total.estInspect + P.total.estRenew + P.total.estRepair && P.months.every((x) => x.est === x.estInspect + x.estRenew + x.estRepair));
  const PV = C.annualPlan(A, E, 2026, { life: LIFE, today: '2026-11-03', kind: 'visit' });
  t('事業所で絞る: 訪問の設備・記録だけ', PV.renew.map((x) => x.asset_id).join() === 'p3' && PV.total.act === 0 && PV.total.plan === 1 && PV.total.prevRepair === 0, PV.total);
  const P27 = C.annualPlan(A, E, 2027, { life: LIFE, today: '2026-11-03' });
  const m27 = (ym) => P27.months.find((x) => x.ym === ym);
  t('来年度: 周期の予定は年度の中で繰り返す（6か月 → 5月・11月）・前の年度より前の予定日は carry', ids(m27('2027-05').plan).includes('p1@2027-05-10') && ids(m27('2027-11').plan).includes('p1@2027-11-10')
    && P27.carry.some((x) => x.asset_id === 'p7'));
  /* ★来年度を選んでも、今日の時点でまだ期限前の予定は「年度の前から残る予定」に数えない（反証レビュー 2026-12-12） */
  {
    const AF = [{ id: 'f1', kind: 'facility', place_key: 'room:201', category: 'aircon', name: '架空先の点検', status: 'active', next_due: '2027-01-10' },
      { id: 'f2', kind: 'facility', place_key: 'room:202', category: 'aircon', name: '架空過ぎた点検', status: 'active', next_due: '2026-10-01' }];
    const PF = C.annualPlan(AF, [], 2027, { today: '2026-12-12' });
    t('★来年度: 期限前（2027-01-10）の予定は carry に入れず、今日より前（2026-10-01）だけ入れる', PF.carry.length === 1 && PF.carry[0].asset_id === 'f2', PF.carry);
  }
  t('来年度: 年度より前の予定日でも周期があれば年度の中へ進めて置く（3か月 → 4・7・10・1月）', ['2027-04', '2027-07', '2027-10', '2028-01'].every((k) => ids(m27(k).plan).includes('p2@' + k)), P27.months.map((x) => x.ym + ':' + ids(x.plan)));
  t('形の違う年度は null・耐用年数が無ければ更新の欄は空で noLife に全種類', C.annualPlan(A, E, 'x') === null && C.annualPlan(A, E, 1999) === null
    && C.annualPlan(A, E, 2026, { today: '2026-11-03' }).renew.length === 0 && C.annualPlan(A, E, 2026, { today: '2026-11-03' }).noLife.join() === 'aircon,kitchen,water,vehicle');
  t('空の入力でも 12 か月を返す', C.annualPlan(null, null, 2026, {}).months.length === 12 && C.annualPlan([], [], 2026, {}).total.est === 0);
  t('タブに「年間の計画」（plan）がある・UI 状態の復元で plan を戻せる', C.TABS.indexOf('plan') >= 0 && C.restoreUiState({ tab: 'plan' }).tab === 'plan');
}

group('点検の指摘（2026-12-13 本人指示・共通 DB 0211）');
{
  const T = '2026-12-13';
  const A = [
    { id: 'f1', status: 'active', kind: 'facility', place_key: 'room:101' },
    { id: 'f2', status: 'active', kind: 'visit', place_key: 'place:pv' },
    { id: 'f3', status: 'retired', kind: 'facility', place_key: 'room:102' },
    { id: 'f4', status: 'repairing', kind: 'facility', place_key: 'area:厨房' }
  ];
  const P = [{ id: 'pv', kind: 'visit' }];
  const E = [
    { id: 'x1', asset_id: 'f1', etype: 'inspection', handled_on: '2026-11-01', finding: true, finding_tags: ['repair'], fix_due: '2026-12-12' },   // 期限切れ（昨日）
    { id: 'x2', asset_id: 'f1', etype: 'inspection', handled_on: '2026-12-01', finding: true, finding_tags: ['wear'], fix_due: '2027-01-31' },     // 同じ設備の2件目＝1つと数える
    { id: 'x3', asset_id: 'f2', etype: 'inspection', handled_on: '2026-11-15', finding: true, finding_note: '架空の指摘', fix_due: '2026-12-13' },  // 期限の当日＝まだ期限内
    { id: 'x4', asset_id: 'f3', etype: 'inspection', handled_on: '2026-10-01', finding: true, finding_tags: ['broken'] },                          // 廃棄した設備＝数えない
    { id: 'x5', asset_id: 'f4', etype: 'inspection', handled_on: '2026-10-01', finding: true, finding_tags: ['fault'], fixed_on: '2026-10-20' },  // 直した
    { id: 'x6', asset_id: 'f4', etype: 'inspection', handled_on: '2026-10-02', finding: true, finding_tags: ['fault'], cancelled_at: '2026-10-03T00:00:00Z' }, // 取り消し
    { id: 'x7', asset_id: 'f4', etype: 'inspection', handled_on: '2026-11-02', finding: false },                                                  // 指摘なし
    { id: 'x8', asset_id: null, kind: 'facility', place_key: 'area:屋上', etype: 'inspection', handled_on: '2026-11-03', finding: true, finding_tags: ['adjust'] }, // 場所だけ＝記録ごとに1つ
    { id: 'x9', asset_id: null, kind: 'facility', place_key: 'area:屋上', etype: 'inspection', handled_on: '2026-11-04', finding: true, finding_tags: ['clean'], fix_due: '2026-11-30' }
  ];
  const r = C.openFindings(A, E, T, { places: P });
  t('残っている設備の数: 設備ごとに1つ・場所だけの記録は記録ごと・廃棄・直した・取り消し・指摘なしは数えない', r.open === 4, r);
  t('直す期限を過ぎた数: 期限の翌日から（当日は数えない）', r.over === 2 && r.items.filter((u) => u.over).map((u) => u.key).sort().join() === 'a:f1,e:x9', r.items.map((u) => [u.key, u.over]));
  t('並び: 期限切れ → 期限の早い順 → 期限なし', r.items.map((u) => u.key).join() === 'e:x9,a:f1,a:f2,e:x8', r.items.map((u) => u.key));
  t('同じ設備の指摘は新しい順に並び、いちばん早い期限を持つ', r.items[1].events.map((e) => e.event_id).join() === 'x2,x1' && r.items[1].due === '2026-12-12');
  t('事業所で絞る（訪問だけ）', C.openFindings(A, E, T, { kind: 'visit', places: P }).open === 1 && C.openFindings(A, E, T, { kind: 'daycare', places: P }).open === 0);
  t('状態: 書いていない・指摘なし・直した・期限切れ・残り', C.findingState({}, T) === 'none' && C.findingState(E[6], T) === 'none' && C.findingState(E[4], T) === 'fixed'
    && C.findingState(E[0], T) === 'over' && C.findingState(E[2], T) === 'open' && C.findingState(E[5], T) === 'none');
  t('壊れた入力でも落ちない', C.openFindings(null, null, T).open === 0 && C.openFindings([], [null, 1, 'x'], '').open === 0);
  const m = C.menuDueSummary(A, E, [], T);
  t('メニューの札の控え: find＝残り4・findOver＝期限切れ2（件数だけ）', m.find === 4 && m.findOver === 2 && !JSON.stringify(m).includes('f1') && !JSON.stringify(m).includes('屋上'), m);
  const pl = C.annualPlan(A, E, 2026, { today: T, places: P });
  t('年間の計画にも同じ数（事業所の絞りに従う）', pl.findings.open === 4 && pl.findings.over === 2 && C.annualPlan(A, E, 2026, { today: T, places: P, kind: 'visit' }).findings.open === 1, pl.findings);
  t('決まった語の一覧: code は英小文字・重なりなし・10 個まで（共通 DB の形）',
    C.FINDING_TAGS.length <= 10 && C.FINDING_TAGS.every((x) => /^[a-z]{1,20}$/.test(x.code)) && new Set(C.FINDING_TAGS.map((x) => x.code)).size === C.FINDING_TAGS.length);
  t('保存された語: 形の違う物と重なりを落とし、知らない code は残す', C.findingTagsOf(['repair', 'repair', 'Bad', 3, 'zzz']).join() === 'repair,zzz' && C.findingTagsOf(null).length === 0);
  // 窓の値から保存の値
  const f1 = C.findingFromForm({ has: 'yes', tags: ['wear', 'repair', 'wear', 'nope'], note: '架空の中身 \n', fix_due: '2026-12-31', fixed_on: '' }, 'inspection');
  t('指摘あり: 語は一覧にある物だけ・重なりなし・自由記載は末尾の空白を外す・空の日は null',
    f1.errors.length === 0 && f1.value.finding === true && f1.value.finding_tags.join() === 'wear,repair' && f1.value.finding_note === '架空の中身'
    && f1.value.fix_due === '2026-12-31' && f1.value.fixed_on === null, f1);
  t('指摘あり・中身なしは止める', C.findingFromForm({ has: 'yes', tags: [], note: '  ' }, 'inspection').errors.length === 1);
  { const fk = C.findingFromForm({ has: 'yes', tags: ['oldword', 'nope'], keep: ['oldword'], note: '' }, 'inspection');
    { const as = [{ id: 'a1', name: '甲' }, { id: 'a2', name: '乙' }];
    const iv = (id, asset, fix_due, extra) => Object.assign({ id, asset_id: asset, place_key: 'room:101', etype: 'inspection', handled_on: '2026-10-01', finding: true, finding_tags: ['repair'], fix_due }, extra || {});
    const m2 = C.menuDueSummary(as, [iv('f1', 'a1', '2026-11-20'), iv('f2', 'a1', '2026-11-01'), iv('f3', 'a2', null), iv('f4', 'a2', '2026-10-01', { fixed_on: '2026-10-05' })], [], '2026-11-03');
    const m3 = C.menuDueSummary(as, [iv('f1', 'a1', '0026-12-01'), iv('f3', 'a2', '2026-12-20')], [], '2026-11-03');
    t('札の控えの fdue: 年を2桁で打った期限（0026）がある時は fdue を書かず、数えた日の findOver に任せる（メニューの札を消さない）', m3.find === 2 && m3.findOver === 1 && !('fdue' in m3), m3);
    t('札の控えの fdue: 残っている指摘の直す期限の日付だけ（設備ごとにいちばん早い日・期限なしと直した分は入れない・日付の順）', m2.find === 2 && m2.findOver === 1 && JSON.stringify(m2.fdue) === JSON.stringify(['2026-11-01']), m2); }
  t('前の記録の今の一覧に無い語（keep）は残す・keep に無い知らない語は落とす・それだけでも中身ありとする', fk.errors.length === 0 && fk.value.finding_tags.join() === 'oldword', fk); }
  t('自由記載 1001 文字は止める・日付でない期限は止める', C.findingFromForm({ has: 'yes', note: 'あ'.repeat(1001) }, 'inspection').errors.length === 1
    && C.findingFromForm({ has: 'yes', tags: ['repair'], fix_due: '2026-02-30' }, 'inspection').errors.length === 1);
  const f2 = C.findingFromForm({ has: 'no', tags: ['repair'], note: 'x', fix_due: '2026-12-31' }, 'inspection');
  t('指摘なし: finding だけ false・ほかは空', f2.value.finding === false && f2.value.finding_tags === null && f2.value.fix_due === null && f2.errors.length === 0);
  const f3 = C.findingFromForm({ has: 'yes', tags: ['repair'] }, 'repair');
  t('点検でない種類・書かない時は5つとも null を送る（前の指摘を残さない）', Object.keys(f3.value).length === 5 && Object.values(f3.value).every((v) => v === null)
    && Object.values(C.findingFromForm({ has: '' }, 'inspection').value).every((v) => v === null));
  t('一覧の短い文: 語の名前・無ければ自由記載の頭', C.findingLabel(E[0]) === '要修理' && C.findingLabel(E[2]) === '架空の指摘' && C.findingLabel(E[6]) === '');
  t('探す: 指摘の語と自由記載でも引ける', C.matchEvent(E[0], '要修理', {}) && C.matchEvent(E[2], '架空の指摘', {}) && !C.matchEvent(E[6], '要修理', {}));
}

group('23. 更新を考える（直近3年の指摘・修繕の回数と費用・50%・同じ指摘3回・2026-12-14 本人指示）');
{
  const T = '2026-12-14';
  const A = [
    { id: 'h1', kind: 'facility', category: 'aircon', name: '架空エアコンA', status: 'active', price: 100000 },
    { id: 'h2', kind: 'facility', category: 'aircon', name: '架空エアコンB', status: 'active', price: 100000 },
    { id: 'h3', kind: 'visit', category: 'vehicle', name: '架空の車', status: 'active' },
    { id: 'h4', kind: 'facility', category: 'water', name: '架空給湯器', status: 'active', price: 0 },
    { id: 'h5', kind: 'facility', category: 'water', name: '架空の廃棄した給湯器', status: 'retired', price: 10 },
    { id: 'h6', kind: 'facility', category: 'kitchen', name: '架空冷蔵庫', status: 'repairing', price: 80000 },
  ];
  const insp = (id, asset, d, tags, extra) => Object.assign({ id, asset_id: asset, etype: 'inspection', handled_on: d, finding: true, finding_tags: tags }, extra || {});
  const E = [
    // h1: 修理＋交換でちょうど 50,000円（50%ちょうど＝入れない）
    { id: 'r1', asset_id: 'h1', etype: 'repair', handled_on: '2025-01-01', amount: 30000 },
    { id: 'r2', asset_id: 'h1', etype: 'replace', handled_on: '2026-06-01', amount: 20000 },
    { id: 'r3', asset_id: 'h1', etype: 'cleaning', handled_on: '2026-06-02', amount: 90000 },   // 清掃は修繕に数えない
    // h2: 50,001円（50%を超える）。3年前の同じ日の記録は入り、その前の日は入らない
    { id: 'r4', asset_id: 'h2', etype: 'repair', handled_on: '2023-12-14', amount: 50001 },
    { id: 'r5', asset_id: 'h2', etype: 'repair', handled_on: '2023-12-13', amount: 99999 },
    { id: 'r6', asset_id: 'h2', etype: 'repair', handled_on: '2026-01-01', amount: 99999, cancelled_at: '2026-01-02T00:00:00+09:00' },   // 取り消しは数えない
    { id: 'r7', asset_id: 'h2', etype: 'repair', amount: 99999 },   // 日付の無い記録は数えない
    { id: 'r8', asset_id: 'h2', etype: 'repair', handled_on: '2026-12-15', amount: 99999 },   // 今日より後は数えない
    // h3（費用なし）: 同じ指摘「劣化」3回（直した指摘も数える）＋「要修理」2回
    insp('f1', 'h3', '2024-03-01', ['wear', 'repair'], { fixed_on: '2024-04-01' }), insp('f2', 'h3', '2025-03-01', ['wear', 'repair']), insp('f3', 'h3', '2026-03-01', ['wear']),
    // h4（費用 0）: 違う指摘を3回・自由記載だけの指摘1回（同じ指摘にはならない）
    insp('f4', 'h4', '2025-01-01', ['wear']), insp('f5', 'h4', '2025-02-01', ['broken']), insp('f6', 'h4', '2025-03-01', ['fault']),
    insp('f7', 'h4', '2025-04-01', [], { finding_note: '架空の自由記載' }),
    // h5（廃棄）: 数えない
    { id: 'r9', asset_id: 'h5', etype: 'repair', handled_on: '2026-01-01', amount: 100 },
    // h6: 同じ指摘 2回（足りない）・1件は取り消し・「指摘なし」は数えない
    insp('f8', 'h6', '2025-01-01', ['clean']), insp('f9', 'h6', '2025-02-01', ['clean']), insp('f10', 'h6', '2025-03-01', ['clean'], { cancelled_at: '2025-03-02T00:00:00+09:00' }),
    insp('f11', 'h6', '2025-04-01', ['clean'], { finding: false }),
    // 場所だけの記録は数えない
    { id: 'r10', asset_id: null, place_key: 'room:101', etype: 'repair', handled_on: '2026-01-01', amount: 1 },
  ];
  const R = C.rethinkList(A, E, T);
  const row = (id) => R.rows.find((r) => r.asset_id === id);
  t('期間は3年前の同じ日〜今日', R.from === '2023-12-14' && R.to === T && R.years === 3, R);
  t('設備ごとの数は廃棄していない設備の全部（廃棄した設備は出さない）', R.rows.map((r) => r.asset_id).join() === 'h1,h2,h3,h4,h6', R.rows.map((r) => r.asset_id));
  t('修繕は修理と交換だけ（清掃は数えない）: h1 は2回 50,000円', row('h1').repairCount === 2 && row('h1').repairSum === 50000, row('h1'));
  t('★ちょうど50%は一覧に入れない', row('h1').overCost === false && row('h1').ratio === 50 && !R.items.some((r) => r.asset_id === 'h1'));
  t('★割合の文: 50%を超えたのに切り捨てで 50 になる時は「50%超」・ちょうど 50% は「50%」・費用なしは空', row('h2').ratio === 50 && C.rethinkRatioText(row('h2')) === '50%超' && C.rethinkRatioText(row('h1')) === '50%'
    && C.rethinkRatioText({ ratio: 63, overCost: true }) === '63%' && C.rethinkRatioText(row('h3')) === '' && C.rethinkRatioText(null) === '');
  t('★50%を1円でも超えれば入れる・3年前の同じ日は入り前の日・取り消し・日付なし・今日より後は入らない', row('h2').repairSum === 50001 && row('h2').repairCount === 1 && row('h2').overCost === true, row('h2'));
  t('同じ指摘3回（直した指摘も数える）は費用が無くても一覧に入る・2回の語は入れない', row('h3').findCount === 3 && JSON.stringify(row('h3').same) === JSON.stringify([{ code: 'wear', count: 3 }]) && R.items.some((r) => r.asset_id === 'h3'), row('h3'));
  t('違う指摘3回・自由記載だけの指摘は「同じ指摘」にしない（指摘の数には入る）', row('h4').findCount === 4 && row('h4').same.length === 0 && !R.items.some((r) => r.asset_id === 'h4'), row('h4'));
  t('同じ指摘2回は入れない・取り消し・「指摘なし」は数えない', row('h6').findCount === 2 && row('h6').same.length === 0 && !R.items.some((r) => r.asset_id === 'h6'), row('h6'));
  t('更新の見込みの費用が入っていない設備（無い・0）を数える・廃棄した設備は数えない', R.noCost === 2 && R.noCostIds.join() === 'h3,h4' && row('h3').ratio === null, R);
  t('一覧の並び: 費用の割合の大きい順（費用の無い設備は後）', R.items.map((r) => r.asset_id).join() === 'h2,h3', R.items.map((r) => r.asset_id));
  const RV = C.rethinkList(A, E, T, { kind: 'visit' });
  t('事業所で絞る', RV.rows.map((r) => r.asset_id).join() === 'h3' && RV.items.length === 1 && RV.noCost === 1, RV);
  t('見込みの費用は購入金額（形の違う値・負の数は 0）', C.renewCostOf({ price: 1234.9 }) === 1234 && C.renewCostOf({ price: '5000' }) === 5000 && C.renewCostOf({ price: -1 }) === 0 && C.renewCostOf({}) === 0 && C.renewCostOf(null) === 0);
  t('空の入力でも形を返す', C.rethinkList(null, null, T).rows.length === 0 && C.rethinkList(null, null, T).items.length === 0 && C.rethinkList(null, null, T).noCost === 0);
  const AP = C.annualPlan(A, E, 2024, { today: T });
  t('年間の計画の答えにも同じ一覧（年度に関わらず今日から3年・事業所の絞りに従う）', AP.rethink.items.map((r) => r.asset_id).join() === 'h2,h3' && AP.rethink.from === '2023-12-14'
    && C.annualPlan(A, E, 2026, { today: T, kind: 'facility' }).rethink.items.map((r) => r.asset_id).join() === 'h2', AP.rethink.items);
}

group('24. 来年度の更新の予算案（急ぐ順・置く月・補助金の候補・月ごとの支出の CSV・2026-12-15 本人指示）');
{
  const T = '2026-12-15';   // 今年度 2026・来年度 2027（2027-04-01〜2028-03-31）
  const FIELDS = [
    { id: 'imp', target: 'asset', ftype: 'select', options: ['影響大', '影響中', '影響小'] },
    { id: 'leg', target: 'asset', ftype: 'select', options: ['法定', '任意'] },
    { id: 'off', target: 'asset', ftype: 'select', options: ['影響大'], disabled: true },   // 使わない項目の値は数えない
  ];
  const LIFE = { aircon: { years: 10, basis: '架空の資料' }, kitchen: { years: 8, basis: '' }, fire: { years: 5, basis: '' } };
  const A = [
    // b1: 空調・目安 2027-08-01（来年度の中）・影響小
    { id: 'b1', name: '架空の空調A', category: 'aircon', kind: 'facility', bought_on: '2017-08-01', price: 300000, status: 'active', extra: { imp: '影響小' } },
    // b2: 厨房・目安 2027-01-01（来年度の前に過ぎる）・影響大
    { id: 'b2', name: '架空の冷蔵庫', category: 'kitchen', kind: 'facility', bought_on: '2019-01-01', price: 200000, status: 'active', extra: { imp: '影響大' } },
    // b3: 消防・目安 2028-06-01（来年度の後）だが「法定」の印＋修繕費 60% で「更新を考える」→ 4月・安全あり
    { id: 'b3', name: '架空の火災報知の盤', category: 'fire', kind: 'facility', bought_on: '2023-06-01', price: 100000, status: 'active', extra: { leg: '法定' } },
    // b4: その他・耐用年数なし・同じ指摘3回で「更新を考える」・購入金額なし（合計に入れない）・使わない項目の「影響大」は数えない
    { id: 'b4', name: '架空の物置', category: 'other', kind: 'visit', status: 'active', extra: { off: '影響大' } },
    // b5: 空調・目安 2028-05（来年度の後）・更新を考えない → 入らない
    { id: 'b5', name: '架空の空調B', category: 'aircon', kind: 'facility', bought_on: '2018-05-01', price: 300000, status: 'active', extra: {} },
    // b6: 廃棄・目安が来年度の中でも入らない
    { id: 'b6', name: '架空の廃棄した空調', category: 'aircon', kind: 'facility', bought_on: '2017-09-01', price: 300000, status: 'retired', extra: {} },
    // b7: 空調・目安 2027-10-01・影響小・修繕費の割合 40%（b1 と同じ影響なら割合の大きい方が先）
    { id: 'b7', name: '架空の空調C', category: 'aircon', kind: 'facility', bought_on: '2017-10-01', price: 100000, status: 'active', extra: { imp: '影響小' } },
  ];
  const insp = (id, aid, d, tags, more) => Object.assign({ id, asset_id: aid, etype: 'inspection', handled_on: d, amount: 0, finding: true, finding_tags: tags, fixed_on: '2026-01-01' }, more || {});
  const E = [
    { id: 'x1', asset_id: 'b3', etype: 'repair', handled_on: '2025-06-01', amount: 60000 },
    insp('x2', 'b4', '2025-01-01', ['wear']), insp('x3', 'b4', '2025-06-01', ['wear']), insp('x4', 'b4', '2026-01-01', ['wear']),
    // b1: 直していない指摘「破損」で安全あり
    insp('x5', 'b1', '2026-11-01', ['broken'], { fixed_on: null, fix_due: '2027-01-31' }),
    { id: 'x6', asset_id: 'b7', etype: 'repair', handled_on: '2026-06-01', amount: 40000 },
    // 来年度の修理の見込みの元（今年度 2026 の修理・交換の実績）: x6 の 40,000 と下の 20,000 = 60,000 → 毎月 5,000
    { id: 'x7', asset_id: 'b5', etype: 'replace', handled_on: '2026-05-01', amount: 20000 },
    // 点検の見込みの元: b5 の点検 3,000円・周期 6か月（次回予定 2027-05-01 → 5月と11月）
    { id: 'x8', asset_id: 'b5', etype: 'inspection', handled_on: '2026-11-01', amount: 3000, next_due: '2027-05-01' },
  ];
  A.find((a) => a.id === 'b5').cycle_months = 6;
  const SUBS = { items: [
    { name: '架空の省エネ補助', deadline: '2027-05-31', categories: ['aircon', 'kitchen'] },
    { name: '架空の防災補助', deadline: '2026-12-15', categories: ['fire'], url: 'https://example.invalid/x', note: '架空の注記' },   // 今日が締め切り＝当てはめる
    { name: '架空の締め切りの過ぎた補助', deadline: '2026-12-14', categories: ['aircon'] },
  ] };
  const B = C.budgetPlan(A, E, { today: T, life: LIFE, fields: FIELDS, subsidies: SUBS });
  const it = (id) => B.items.find((x) => x.asset_id === id);
  t('来年度は今日の年度の次（2027-04-01〜2028-03-31）', B.fy === 2027 && B.start === '2027-04-01' && B.end === '2028-03-31', [B.fy, B.start, B.end]);
  t('入るのは来年度の終わりまでに目安が来る設備と「更新を考える」の設備だけ（来年度の後の目安・廃棄は入らない）', B.items.map((x) => x.asset_id).sort().join() === 'b1,b2,b3,b4,b7', B.items.map((x) => x.asset_id));
  t('★急ぐ順: 安全あり（その中も影響 → 割合・影響小の b1 が影響を決めていない b3 より先）→ 影響大 → 影響小 → 影響を決めていない', B.items.map((x) => x.asset_id).join() === 'b1,b3,b2,b7,b4' && B.items.map((x) => x.rank).join() === '1,2,3,4,5', B.items.map((x) => [x.asset_id, x.safety.length, x.impactRank, x.ratio]));
  t('安全の理由: 「法定」の印・直していない指摘の「破損」（直した指摘は数えない）', JSON.stringify(it('b3').safety) === JSON.stringify(['法定点検の設備']) && JSON.stringify(it('b1').safety) === JSON.stringify(['直していない指摘（破損）']) && it('b4').safety.length === 0, [it('b3').safety, it('b1').safety]);
  t('止まった時の影響は選択肢の項目の値（使わない項目の値は数えない）', it('b2').impact === 'high' && it('b2').impactLabel === '大' && it('b1').impact === 'low' && it('b4').impact === '' && it('b4').impactRank === 0);
  t('★置く月: 来年度の中の目安はその月・来年度の前に過ぎる目安と「更新を考える」だけは4月', it('b1').ym === '2027-08' && it('b1').why === 'life' && it('b2').ym === '2027-04' && it('b2').why === 'over' && it('b3').ym === '2027-04' && it('b3').why === 'rethink' && it('b4').ym === '2027-04', B.items.map((x) => [x.asset_id, x.ym, x.why]));
  t('修繕費の割合は「更新を考える」と同じ数（直近3年・費用の無い設備は null）', it('b3').ratio === 60 && it('b3').overCost === true && it('b7').ratio === 40 && it('b4').ratio === null && it('b1').ratio === 0, B.items.map((x) => [x.asset_id, x.ratio]));
  t('★補助金の候補: 締め切りが今日以後で種類が当たる物だけ（締め切りを過ぎた候補は当てはめない）', JSON.stringify(it('b1').subsidies) === JSON.stringify(['架空の省エネ補助']) && JSON.stringify(it('b2').subsidies) === JSON.stringify(['架空の省エネ補助'])
    && JSON.stringify(it('b3').subsidies) === JSON.stringify(['架空の防災補助']) && it('b4').subsidies.length === 0, B.items.map((x) => [x.asset_id, x.subsidies]));
  t('補助金の候補の一覧は締め切りの早い順で、過ぎた候補に印', B.subsidies.map((s) => s.name + (s.expired ? '×' : '')).join() === '架空の締め切りの過ぎた補助×,架空の防災補助,架空の省エネ補助' && B.subsidyBad === 0, B.subsidies);
  t('合計: 更新は購入金額の入った設備だけ・入っていない設備は台数', B.total.renew === 700000 && B.total.renewCount === 4 && B.total.noCost === 1, B.total);
  const m = (ym) => B.months.find((x) => x.ym === ym);
  t('月ごと: 4月に過ぎた目安と「更新を考える」（購入金額のある分）・8月と10月に目安の月', m('2027-04').renew === 300000 && m('2027-04').renewCount === 2 && m('2027-08').renew === 300000 && m('2027-10').renew === 100000, B.months.map((x) => x.renew));
  t('点検・清掃と修理の見込みは来年度の年間の計画と同じ（年間の計画の更新の見込みは使わない＝二重に数えない）', m('2027-05').inspect === 3000 && m('2027-11').inspect === 3000 && B.total.inspect === 6000
    && B.total.repair === 60000 && m('2027-04').repair === 5000 && B.prevRepair === 60000, [B.total, B.months.map((x) => x.inspect)]);
  t('月の合計と年度の合計がそろう', B.months.every((x) => x.total === x.renew + x.inspect + x.repair) && B.total.all === B.months.reduce((s, x) => s + x.total, 0) && B.total.all === 700000 + 6000 + 60000, B.total);
  const BV = C.budgetPlan(A, E, { today: T, life: LIFE, fields: FIELDS, kind: 'visit' });
  t('事業所で絞る', BV.items.map((x) => x.asset_id).join() === 'b4' && BV.total.renew === 0 && BV.total.noCost === 1, BV.items);
  // 反証レビュー 2026-12-15: 指摘の記録の事業所が保存した時のまま（設備の事業所を後で変えた）でも、絞った予算案から安全の理由が落ちない
  const EM = E.map((e) => (e.id === 'x5' ? Object.assign({}, e, { kind: 'visit' }) : e));
  const BF = C.budgetPlan(A, EM, { today: T, life: LIFE, fields: FIELDS, kind: 'facility' });
  t('★事業所で絞っても、記録の事業所が違う指摘で安全の理由が落ちない（指摘は設備の番号で引く）', JSON.stringify((BF.items.find((x) => x.asset_id === 'b1') || {}).safety) === JSON.stringify(['直していない指摘（破損）']) && BF.items[0].asset_id === 'b1', BF.items.map((x) => [x.asset_id, x.safety]));
  t('金額の入っていない点検・清掃の予定の数（noPrice）を合計に持つ', typeof B.total.noPrice === 'number' && B.total.noPrice === B.months.reduce((s, x) => s + (x.noPrice || 0), 0), B.total);
  const BN = C.budgetPlan(A, E, { today: T, fields: FIELDS });
  t('耐用年数が無い時は「更新を考える」の設備だけ', BN.items.map((x) => x.asset_id).sort().join() === 'b3,b4', BN.items.map((x) => x.asset_id));
  t('補助金の候補を書いていない時は空（例外を出さない）', BN.subsidies.length === 0 && BN.subsidyBad === 0 && BN.items.every((x) => x.subsidies.length === 0));
  t('空の入力でも形を返す', (() => { const Z = C.budgetPlan(null, null, { today: T }); return Z && Z.items.length === 0 && Z.months.length === 12 && Z.total.all === 0; })());
  t('3月の今日は来年度＝次の4月から', C.budgetPlan([], [], { today: '2027-03-31' }).fy === 2027 && C.budgetPlan([], [], { today: '2027-04-01' }).fy === 2028);

  say('  （補助金の候補の読み方）');
  const S = (v) => C.subsidiesOf(v, T);
  t('書いていない（null・undefined）は空', S(null).items.length === 0 && S(null).bad.length === 0 && S(undefined).bad.length === 0);
  t('塊でない・items が一覧でない・知らない項目は崩れ', S('x').bad.length === 1 && S([]).bad.length === 1 && S({ items: 'x' }).bad.length === 1 && S({ items: [], foo: 1 }).bad.some((b) => b.where === 'equipSubsidies.foo'));
  t('31件以上は崩れ', S({ items: Array.from({ length: 31 }, (_, i) => ({ name: 'n' + i, deadline: '2027-01-01', categories: ['other'] })) }).bad.length === 1);
  const bad1 = S({ items: [
    { name: '', deadline: '2027-01-01', categories: ['aircon'] },
    { name: '架空A', deadline: '2027/01/01', categories: ['aircon'] },
    { name: '架空B', deadline: '2027-01-01', categories: [] },
    { name: '架空C', deadline: '2027-01-01', categories: ['spaceship'] },
    { name: '架空D', deadline: '2027-01-01', categories: ['aircon'], url: 'http://example.invalid' },
    { name: '架空E', deadline: '2027-01-01', categories: ['aircon'], extra: 1 },
    { name: '<b>架空</b>', deadline: '2027-01-01', categories: ['aircon'] },
    { name: '架空F', deadline: '2027-01-01', categories: ['aircon', 'aircon'] },
    { name: '架空F', deadline: '2027-02-01', categories: ['water'] },
  ] });
  t('★崩れた候補（名前なし・日付の形・種類なし・知らない種類・http・知らない項目・< >・同じ名前）は当てはめず、場所だけを返す', bad1.items.map((x) => x.name).join() === '架空F' && bad1.bad.length === 8
    && bad1.bad.every((b) => /^equipSubsidies\.items\[\d\]$/.test(b.where)) && JSON.stringify(bad1.items[0].categories) === '["aircon"]', bad1);
  t('崩れの文に値（名前）を出さない', !JSON.stringify(bad1.bad).includes('架空'));

  say('  （止まった時の影響の読み方）');
  t('選択肢から外した値・選択肢の項目でない・設備向けでない項目は数えない', C.impactOf({ extra: { a: '影響大' } }, [{ id: 'a', target: 'asset', ftype: 'select', options: ['影響中'] }]) === null
    && C.impactOf({ extra: { a: '影響大' } }, [{ id: 'a', target: 'asset', ftype: 'text', options: ['影響大'] }]) === null
    && C.impactOf({ extra: { a: '影響大' } }, [{ id: 'a', target: 'event', ftype: 'select', options: ['影響大'] }]) === null
    && C.impactOf({ extra: { a: '影響中' } }, [{ id: 'a', target: 'asset', ftype: 'select', options: ['影響中'] }]).code === 'mid' && C.impactOf(null, []) === null);

  say('  （月ごとの支出の見込みの CSV）');
  const csv = C.buildBudgetCsv(B, { officeLabel: '見本の施設' });
  const lines = csv.replace(/^﻿/, '').split('\r\n');
  t('BOM・CRLF・見出しは 名前・種類・事業所・年月・金額（税込）・区分・内訳（2026-12-15 反証レビューで受け取る側の並びに合わせ直した）', csv.charCodeAt(0) === 0xFEFF && csv.endsWith('\r\n') && lines[0] === '名前,種類,事業所,年月,金額（税込）,区分,内訳', lines[0]);
  t('★更新は設備の購入など（capex）・点検・清掃と修理はその月の費用（exp）・0円の行は出さない', lines[1] === '設備の更新 2台,capex,見本の施設,2027-04,300000,設備の購入など,架空の火災報知の盤・架空の冷蔵庫'
    && lines[2] === '設備の修理,exp,見本の施設,2027-04,5000,その月の費用,2026年度の4月から' + T + 'までの修理・交換の実績を12か月に割った額（年度の途中なら少なめ）。見通しが修繕を平均で入れている時は足さない'
    && /^設備の点検・清掃,exp,.*見通しが点検を平均で入れている時は足さない$/.test(lines[3]) && !lines.some((l) => /,0,/.test(l)), lines.slice(0, 4));
  t('金額の合計が年度の合計と一致', lines.slice(1).filter(Boolean).reduce((s, l) => s + Number(l.split(',')[4]), 0) === B.total.all);
  const evil = C.buildBudgetCsv(C.budgetPlan([{ id: 'z', name: '=HYPERLINK("x")', category: 'other', status: 'active', price: 10, extra: {} }],
    [{ id: 'y', asset_id: 'z', etype: 'repair', handled_on: '2026-06-01', amount: 9 }], { today: T }), {});
  t('★設備の名前が = で始まっても数式として動かない・事業所の既定は「全部」', evil.includes(',"\'=HYPERLINK(""x"")"') && evil.includes(',全部,'), evil);
  t('空の予算でも見出しだけ', C.buildBudgetCsv(null) === '﻿名前,種類,事業所,年月,金額（税込）,区分,内訳\r\n');
}

say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
