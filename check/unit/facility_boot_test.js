/* 施設の立ち上げの通し試験の土台（2026-12-08 新設・本人指示）。
   架空の2施設目で全画面を最初から立ち上げる試験は check/facility_boot_e2e.mjs（全画面を2回開くので run-all には入れない）。
   ここでは、その試験が正しく組まれていて、2施設目が「施設が変われば変わる前提」を本当に変えていることを軽く確かめる。
     A 試験（check/facility_boot_e2e.mjs）と2施設目の施設情報（check/fixtures/facility-profile.alt3f.mjs）が公開の許可に入っている
     B 2施設目は見本とも1つ目の架空の施設（alt）とも名前・電話・住所・市区町村・階の名前を共有しない。形は施設情報の確かめを通る
     C 2施設目は 階（3階建て・名前が見本と違う）・事業所（種類・名前）・通所の営業曜日（日曜あり・土曜なし）が見本と違う
     D 架空データは3階の居室の方と、日曜・営業曜日でない土曜の通所の予定を持つ（試験が違いの所を通る）
     E 画面の表は facility-swap.mjs の PAGES・EXTRA_PAGES を使う（二重に持たない）
   実行: node check/unit/facility_boot_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

(async () => {
  console.log('\n— A. 公開の許可 —');
  const GI = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  t('.gitignore に試験の許可（!/check/facility_boot_e2e.mjs）がある', /^!\/check\/facility_boot_e2e\.mjs$/m.test(GI));
  t('2施設目は材料の許可（!/check/fixtures/*.mjs）に入る名前', /^!\/check\/fixtures\/\*\.mjs$/m.test(GI) && fs.existsSync(path.join(ROOT, 'check', 'fixtures', 'facility-profile.alt3f.mjs')));

  const boot = await import(pathToFileURL(path.join(ROOT, 'check', 'facility_boot_e2e.mjs')).href);
  const swap = await import(pathToFileURL(path.join(ROOT, 'check', 'facility-swap.mjs')).href);
  const p = (await import(pathToFileURL(boot.BOOT_PROFILE_FILE).href)).default;
  const alt = (await import(pathToFileURL(swap.ALT_PROFILE_FILE).href)).default;
  const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'facility-profile.sample.json'), 'utf8'));

  console.log('\n— B. 見本・1つ目の架空の施設と名前を共有しない —');
  const words = (q) => {
    const w = swap.profileNames(q).slice();
    const add = (v) => { if (typeof v === 'string' && v.trim()) w.push(v.trim()); };
    add(q.municipality);
    for (const o of q.offices || []) { add(o.tel); add(o.address); }
    for (const f of q.floors || []) add(f.label);
    if (q.support) { add(q.support.contactTel); add(q.support.contactName); }
    for (const c of q.visitingClinics || []) for (const a of c.aliases || []) add(a);
    return [...new Set(w)];
  };
  const wp = words(p);
  for (const [nm, other] of [['見本', sample], ['1つ目の架空の施設', alt]]) {
    const wo = words(other);
    const shared = wp.filter((a) => wo.some((s) => a.includes(s) || s.includes(a)));
    t(nm + 'と名前・電話・住所・市区町村・階の名前を共有しない（含む形も無い）', shared.length === 0, shared);
  }
  const { checkFacilityProfile } = await import(pathToFileURL(path.join(ROOT, 'check', 'facility-secret-check.mjs')).href);
  const chk = checkFacilityProfile(JSON.stringify(p), JSON.stringify(sample));
  t('2施設目は施設情報の確かめ（facility-secret-check）を通る', chk.ok, chk.errors);

  console.log('\n— C. 施設が変われば変わる前提を変えてある —');
  const floors = p.floors || [];
  t('3階建て（no 1・2・3）', JSON.stringify(floors.map((f) => f.no)) === '[1,2,3]', floors);
  t('階の名前は見本の名前と違い、1〜4字で互いに別（デイ利用表が3階以上の区画を作る決まり）',
    floors.every((f) => typeof f.label === 'string' && [...f.label].length >= 1 && [...f.label].length <= 4 && !sample.floors.some((s) => s.label === f.label))
    && new Set(floors.map((f) => f.label)).size === floors.length, floors);
  t('間取り（roomPlan）が3階分（f1・f2・f3）', JSON.stringify(Object.keys(p.roomPlan || {}).sort()) === '["f1","f2","f3"]');
  const dc = (p.offices || []).find((o) => o.kind === '通所');
  t('通所の営業曜日に日曜があり、土曜が無い', !!dc && Array.isArray(dc.days) && dc.days.includes('日') && !dc.days.includes('土'), dc && dc.days);
  const fac = (p.offices || []).find((o) => o.kind === '施設');
  const sfac = sample.offices.find((o) => o.kind === '施設'), sdc = sample.offices.find((o) => o.kind === '通所');
  t('施設・通所の事業所の種類（type）が見本と違う', !!fac && !!dc && fac.type !== sfac.type && dc.type !== sdc.type, [fac && fac.type, dc && dc.type]);
  t('昼食の場所の呼び名（daycareNotes）と食事の時刻（mealTimes）を見本の既定と違う値で書いてある',
    p.daycareNotes && p.daycareNotes.lunchPlace && p.mealTimes && JSON.stringify(p.mealTimes) !== JSON.stringify(sample.mealTimes));

  console.log('\n— D. 架空データが違いの所を通る —');
  const recs = boot.bootRecords();
  t('入居者の居室に 1階・2階・3階 がそろう', ['1', '2', '3'].every((f) => recs.some((r) => r.room.startsWith(f))), recs.map((r) => r.room));
  const db = boot.bootCareDb(recs);
  const dcEv = db.residents.flatMap((r) => r.events.filter((e) => e.serviceType === 'daycare'));
  t('通所の予定に日曜（6）がある', dcEv.some((e) => e.dayOfWeek === 6));
  t('営業曜日でない土曜（5）の通所の予定が1件だけある', dcEv.filter((e) => e.dayOfWeek === 5).length === 1);
  t('3階の方にも通所の予定がある', db.residents.some((r) => String(r.room).startsWith('3') && r.events.some((e) => e.serviceType === 'daycare')));
  t('週間計画の方と入居者マスタの方は同じ番号でつながる', db.residents.every((r, i) => r.masterId === recs[i].id && r.room === recs[i].room));

  console.log('\n— F. 演習の架空の3施設目（2階建て・通所なし・2026-12-13） —');
  const nodcFile = path.join(ROOT, 'check', 'fixtures', 'facility-profile.alt2f-nodc.mjs');
  const q = (await import(pathToFileURL(nodcFile).href)).default;
  const wq = words(q);
  for (const [nm, other] of [['見本', sample], ['1つ目の架空の施設', alt], ['2施設目', p]]) {
    const wo = words(other);
    const shared = wq.filter((a) => wo.some((s) => a.includes(s) || s.includes(a)));
    t('3施設目は' + nm + 'と名前・電話・住所・市区町村・階の名前を共有しない（含む形も無い）', shared.length === 0, shared);
  }
  t('3施設目は2階建てで、事業所は施設と訪問だけ（通所なし）', JSON.stringify((q.floors || []).map((f) => f.no)) === '[1,2]' && JSON.stringify((q.offices || []).map((o) => o.kind)) === '["施設","訪問"]');
  /* 通所の無い施設は今の形の確かめを通らない（手順書の手順1の 4・代表者の判断待ち）。作り方が決まって確かめを変えたら、ここと手順書を一緒に直す */
  const chkQ = checkFacilityProfile(JSON.stringify(q), JSON.stringify(sample));
  t('3施設目（通所なし）は今の形の確かめで止まる（事業所の3つの決まり・手順書の手順1の 4 と同じ）', !chkQ.ok && chkQ.errors.some((e) => /offices/.test(JSON.stringify(e))), chkQ.errors);
  const r2 = boot.bootRecords([1, 2]);
  t('2階建ての架空データは居室が 1階・2階 だけ', r2.every((r) => /^[12]/.test(r.room)) && r2.some((r) => r.room.startsWith('2')), r2.map((r) => r.room));
  const db2 = boot.bootCareDb(r2, { daycare: false });
  t('通所の無い施設の架空データは通所の予定を持たない', db2.residents.every((r) => r.events.every((e) => e.serviceType !== 'daycare')));
  const db3 = boot.bootCareDb(boot.bootRecords(), { days: [0, 1, 2, 3, 4, 6] });
  t('2施設目の架空データは曜日を渡しても渡さなくても同じ', JSON.stringify(db3) === JSON.stringify(boot.bootCareDb(boot.bootRecords())));

  console.log('\n— E. 画面の表は二重に持たない —');
  const src = fs.readFileSync(path.join(ROOT, 'check', 'facility_boot_e2e.mjs'), 'utf8');
  t('facility-swap.mjs の PAGES・EXTRA_PAGES を import して使う', /import \{[^}]*\bPAGES\b[^}]*\bEXTRA_PAGES\b[^}]*\} from '\.\/facility-swap\.mjs'/.test(src));
  t('画面の名前の表（.html の並び）を自分で持たない', !/\[\s*'[a-z-]+\.html',\s*'[a-z-]+\.html'/.test(src));

  console.log(`\n${pass} 合格 / ${fail} 不合格`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 試験が止まった: ' + (e && e.message)); process.exit(1); });
