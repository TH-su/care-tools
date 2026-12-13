/* check/fixtures/facility-profile.alt2f-nodc.mjs — 架空の3施設目（2階建て・通所なし・事業所の組み合わせが違う）（2026-12-13 新設・施設の導入の演習）
 *
 * 導入手順書（docs/施設の導入手順書.md）だけを渡された人が最初から立ち上げる演習に使う架空の施設。
 * 見本・1つ目の架空の施設（facility-profile.alt.mjs）・2施設目（facility-profile.alt3f.mjs）のどれとも名前を共有しない。
 *   ・階: 2階建て。階の名前は「本館1F・本館2F」
 *   ・事業所: 施設（介護付有料老人ホーム）と訪問（訪問看護）の2つだけ。通所は無い
 *   ・食事の時刻・貼り薬・間取り（2階分）も見本と違う値
 * ・2026-12-13 代表者の決定「通所・訪問の無い施設も導入できるようにする」で、形の確かめ（facility-secret-check.mjs）を通る施設になった。
 *   通しの試験 node check/facility_boot_e2e.mjs --profile check/fixtures/facility-profile.alt2f-nodc.mjs で、メニューにデイの区分が無い・
 *   デイ利用表に「通所の事業所がありません」の帯・週間計画の一覧に通所の列が無いことを確かめる
 * ・電話は最初の組が 0 だけ・事業所番号は 000000 で始まる・住所は「架空」の語入り
 */
export default {
  version: 1,
  _note: '施設の導入の演習に使う架空の3施設目（2階建て・通所なし）。本番の値ではない',
  corpName: '架空あおば会',
  facilityName: '架空あおばの森',
  municipality: '架空峰町',
  corpSettings: { homeGuidelineName: '', homeGuidelineUrl: '' },
  support: {
    contactName: '架空あおばの森 受付',
    contactTel: '000-555-6666',
    hours: '平日 8:30〜17:30',
    emergency: '架空あおばの森 受付 000-555-6666（夜間は当直の職員へ）',
    replyTarget: '受け付けてから3営業日以内',
  },
  offices: [
    { kind: '施設', type: '介護付有料老人ホーム', name: '架空あおばの森', formalName: '介護付有料老人ホーム 架空あおばの森', officeNo: '0000000031', address: '架空県架空峰町1-2-3', tel: '000-555-6666', aliases: [] },
    { kind: '訪問', type: '訪問看護', name: '架空あおば看護', formalName: '訪問看護ステーション 架空あおば看護', officeNo: '0000000032', address: '架空県架空峰町1-2-4', tel: '000-555-6667', aliases: [] },
  ],
  floors: [{ no: 1, label: '本館1F' }, { no: 2, label: '本館2F' }],
  mealTimes: { breakfast: '08:00', lunch: '12:15', snack: '15:15', dinner: '18:15' },
  patchCalendar: { drug: '架空あおばパッチ', sites: [{ name: '左の背中', short: '左背' }, { name: '右の背中', short: '右背' }, { name: '左の腰', short: '左腰' }, { name: '右の腰', short: '右腰' }] },
  visitingClinics: [{ name: '架空あおば診療所', aliases: ['架空あおば'] }],
  roomPlan: {
    f1: { title: '居室の割り当て（本館1F）', align: 'left', ar: [800, 400], cols: [40, 180, 180, 180, 40], rows: [40, 200, 160],
      cells: [{ r: 1, rs: 1, c: 1, room: '101' }, { r: 1, rs: 1, c: 2, room: '102' }, { r: 1, rs: 1, c: 3, room: '103' }] },
    f2: { title: '居室の割り当て（本館2F）', align: 'left', ar: [800, 400], cols: [40, 180, 180, 180, 40], rows: [40, 200, 160],
      cells: [{ r: 1, rs: 1, c: 1, room: '201' }, { r: 1, rs: 1, c: 2, room: '202' }, { r: 1, rs: 1, c: 3, room: '203' }] },
  },
};
