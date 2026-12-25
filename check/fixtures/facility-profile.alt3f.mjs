/* check/fixtures/facility-profile.alt3f.mjs — 架空の2施設目（3階建て・事業所が違う・通所の営業曜日が違う）（2026-12-08 新設・施設の立ち上げの通し試験 facility_boot_e2e.mjs）
 *
 * 見本（facility-profile.sample.json＝2階建て・月〜土）と、facility-swap.mjs の2つ目の施設（facility-profile.alt.mjs）の
 * どちらとも名前を共有しない架空の施設。名前だけでなく、施設が変われば変わる前提を変えてある:
 *   ・階: 3階建て。階の名前も「東一階・東二階・東三階」（見本の １階・２階 と違う）
 *   ・事業所: 施設の種類がサービス付き高齢者向け住宅・通所は地域密着型でない通所介護（名前・番号・住所・電話も全部違う）
 *   ・営業曜日: 通所は 日曜営業・土曜休み（days）
 *   ・食事の時刻・昼食の場所の呼び名・貼り薬の場所・間取り（3階分）も見本と違う値
 * ・形は facility-secret-check.mjs の判定を通る（事業所の kind は 施設/訪問/通所 の3つ。訪問の無い施設は今の形の確かめが通さないので、
 *   試験の合否には使わない。直書きの一覧に載せてある）
 * ・電話は最初の組が 0 だけ・事業所番号は 000000 で始まる・住所は「架空」の語入り（公開の守りの試験 facility_names_zero が見本として通す形）
 * ★この名前は見本・1つ目の架空の施設の名前と1文字列も共有しない（check/unit/facility_boot_test.js が確かめる）
 */
export default {
  version: 1,
  _note: '施設の立ち上げの通し試験に使う架空の2施設目（3階建て・日曜営業）。本番の値ではない',
  corpName: '架空そよ風会',
  facilityName: '架空そよ風の丘',
  municipality: '架空浜村',
  corpSettings: { homeGuidelineName: '', homeGuidelineUrl: '' },
  support: {
    contactName: '架空そよ風の丘 窓口',
    contactTel: '000-333-4444',
    hours: '毎日 9:00〜18:00',
    emergency: '架空そよ風の丘 窓口 000-333-4444（夜間は宿直の職員へ）',
    replyTarget: '受け付けてから2営業日以内',
  },
  offices: [
    { kind: '施設', type: 'サービス付き高齢者向け住宅', name: '架空そよ風の丘', formalName: 'サービス付き高齢者向け住宅 架空そよ風の丘', officeNo: '', address: '架空県架空浜村7-8-9', tel: '000-333-4444', aliases: [] },
    { kind: '訪問', type: '訪問介護', name: '架空そよ風ケア', formalName: 'ヘルパーステーション 架空そよ風ケア', officeNo: '0000000021', address: '架空県架空浜村7-8-10', tel: '000-333-4445', aliases: [] },
    { kind: '通所', type: '通所介護', name: '架空そよ風デイ', formalName: 'デイサービスセンター 架空そよ風デイ', officeNo: '0000000022', address: '架空県架空浜村7-8-11', tel: '000-333-4446', aliases: [],
      days: ['月', '火', '水', '木', '金', '日'] },
  ],
  floors: [{ no: 1, label: '東一階' }, { no: 2, label: '東二階' }, { no: 3, label: '東三階' }],
  mealTimes: { breakfast: '07:30', lunch: '11:45', snack: '14:30', dinner: '17:45' },
  daycareNotes: { lunchPlace: '東食堂', dayPlace: '西館' },
  patchCalendar: { drug: '架空そよ風テープ', sites: [{ name: '左の胸', short: '左胸' }, { name: '右の胸', short: '右胸' }, { name: '左の上腕', short: '左腕' }, { name: '右の上腕', short: '右腕' }] },
  visitingClinics: [{ name: '架空そよ風医院', aliases: ['架空そよ風'] }],
  roomPlan: {
    f1: { title: '居室の割り当て（東一階）', align: 'left', ar: [800, 400], cols: [40, 180, 180, 180, 40], rows: [40, 200, 160],
      cells: [{ r: 1, rs: 1, c: 1, room: '101' }, { r: 1, rs: 1, c: 2, room: '102' }, { r: 1, rs: 1, c: 3, room: '103' }] },
    f2: { title: '居室の割り当て（東二階）', align: 'left', ar: [800, 400], cols: [40, 180, 180, 180, 40], rows: [40, 200, 160],
      cells: [{ r: 1, rs: 1, c: 1, room: '201' }, { r: 1, rs: 1, c: 2, room: '202' }, { r: 1, rs: 1, c: 3, room: '203' }] },
    f3: { title: '居室の割り当て（東三階）', align: 'left', ar: [800, 400], cols: [40, 180, 180, 180, 40], rows: [40, 200, 160],
      cells: [{ r: 1, rs: 1, c: 1, room: '301' }, { r: 1, rs: 1, c: 2, room: '302' }, { r: 1, rs: 1, c: 3, room: '303' }] },
  },
};
