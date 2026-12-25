/* フェイスシートの年齢を、入居者マスタの写真つき一覧と同じ部品（res-photo-calc.js の ageOn）で数えることの試験（2026-12-07 本人指示）。
   守ること:
     1. フェイスシートは res-photo-calc.js を、入居者マスタと同じ版で読み込む（画面の処理より前）
     2. 「YYYY-MM-DD」ちょうどの生年月日は ageOn を通る
     3. 表示は前と1つも変わらない: 前の数え方（端末の時計の日付）と、架空の生年月日の全部で同じ値を返す
        （無い日付・時刻つき・別の書き方・空は前の数え方のまま）
     4. 部品が無い・壊れている時も前の数え方で動き、例外を外へ出さない
   実行: node check/unit/facesheet_age_same_test.js */
'use strict';
/* 端末は国内（日本の時間帯）。前の数え方は UTC より西の時間帯では誕生日の前日に1歳多く出ていた（部品の方が正しい）ので、比べるのは日本の時間帯で */
process.env.TZ = 'Asia/Tokyo';
const fs = require('fs'), vm = require('vm'), path = require('path');
const { readFacesheet } = require('../facesheet-page.cjs');
const ROOT = path.join(__dirname, '..', '..');
const FS = readFacesheet(path.join(ROOT, 'facesheet.html'));
const RM = fs.readFileSync(path.join(ROOT, 'resident-master.html'), 'utf8');
const P = require(path.join(ROOT, 'res-photo-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* 前の数え方（2026-12-06 までの calcAge の本文そのまま） */
function oldAge(birthISO) { if (!birthISO) return ''; var b = new Date(birthISO); if (isNaN(b)) return ''; var n = new Date(); var a = n.getFullYear() - b.getFullYear(); var m = n.getMonth() - b.getMonth(); if (m < 0 || (m === 0 && n.getDate() < b.getDate())) a--; return a >= 0 && a < 140 ? a : ''; }

const LINE = (FS.match(/function calcAge\(birthISO\)\{[^\n]*\}/) || [''])[0];
function load(win, extra) { const box = Object.assign({ window: win }, extra || {}); vm.createContext(box); vm.runInContext(LINE, box); return box; }

console.log('\n— 1. 部品の読み込み —');
{
  const fv = (FS.match(/<script src="res-photo-calc\.js\?v=([^"]+)"><\/script>/) || [])[1];
  const rv = (RM.match(/<script src="res-photo-calc\.js\?v=([^"]+)"><\/script>/) || [])[1];
  t('★フェイスシートが res-photo-calc.js を読み込む', !!fv, fv);
  t('★版は入居者マスタと同じ', fv && fv === rv, [fv, rv]);
  const iPart = FS.indexOf('<script src="res-photo-calc.js'), iFn = FS.indexOf('function calcAge(');
  t('画面の処理（calcAge）より前に読み込む', iPart > 0 && iPart < iFn, [iPart, iFn]);
}

console.log('\n— 2・3. 同じ部品を通り、表示は前と同じ —');
{
  let used = 0;
  const box = load({ ResPhotoCalc: { ageOn: (b, d) => { used++; return P.ageOn(b, d); } } });
  const today = new Date(), bad = [];
  let n = 0;
  for (let y = 1880; y <= today.getFullYear() + 1; y++) for (let m = 1; m <= 12; m++) for (const d of [1, 15, 28, 29, 30, 31, today.getDate(), today.getDate() + 1]) {
    const iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); n++;
    if (box.calcAge(iso) !== oldAge(iso) && bad.length < 5) bad.push([iso, box.calcAge(iso), oldAge(iso)]);
  }
  for (const x of ['', null, undefined, '1940/05/01', '1940-04-30T15:00:00.000Z', 'abc', '1940-02-30']) {
    n++; if (box.calcAge(x) !== oldAge(x) && bad.length < 5) bad.push([x, box.calcAge(x), oldAge(x)]);
  }
  t('★「YYYY-MM-DD」の生年月日は ageOn を通る', used > 10000, used);
  t('★' + n + ' 件の架空の生年月日で、前の数え方と同じ値', bad.length === 0, bad);
}

console.log('\n— 4. 部品が無い・壊れている時 —');
{
  const b1 = load({});
  t('部品が無い時は前の数え方', b1.calcAge('1940-05-01') === oldAge('1940-05-01'));
  const got = [];
  const b2 = load({ ResPhotoCalc: { ageOn: () => { throw new Error('壊れた'); } } }, { fsCatchNote_: (w) => got.push(w) });
  let threw = null, v;
  try { v = b2.calcAge('1940-05-01'); } catch (e) { threw = String(e); }
  t('部品が壊れていても例外を外へ出さず前の数え方', threw === null && v === oldAge('1940-05-01'), [threw, v]);
  t('壊れた時は記録に残す（空の catch にしない）', got.length === 1 && got[0] === 'c.calcAge.1', got);
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
