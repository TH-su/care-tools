/* 週間計画の単位・限度額の計算の部品（cs-units-calc.js）の見張り（2026-12-12 本人指示「単位・限度額の計算を画面の外へ」）
   実行: node check/unit/cs_units_vendor_test.js（node --test でも動く）
   作り直し: node check/unit/cs_units_vendor_test.js --write … 今の cs-units-calc.js の sha256 を check/cs-units.json に書く
   守りたいこと:
     cs-units-calc.js の中身が変わったら落ちて、受け口（care-backend の cs-units）の写しを同じ日に直すよう知らせる
     （受け口は写しで単位を数え、画面はその答えを出す。こちらだけ直すと、画面の試験と本番の答えが食い違う）
   一覧の値は care-backend の supabase/functions/cs-units/vendor/MANIFEST.json の files と同じ値にする。 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..');
const LIST = path.join(ROOT, 'check', 'cs-units.json');
const MSG = 'care-backend の受け口 cs-units の写しを同じ日に更新する（node tools/cs-units-sync.mjs --write --care-tools <このフォルダ> の後 cs-units を置き直す）。その後この一覧を直す（--write）';
const shaNow = () => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'cs-units-calc.js'))).digest('hex');

if (process.argv.includes('--write')) {
  fs.writeFileSync(LIST, JSON.stringify({ about: 'care-backend の受け口 cs-units が写す cs-units-calc.js の sha256（vendor/MANIFEST.json の files と同じ値）', files: { 'cs-units-calc.js': shaNow() } }, null, 2) + '\n');
  process.stdout.write('書きました: check/cs-units.json\n');
} else {
  test('cs-units-calc.js の中身が一覧の sha256 と同じ（変わったら受け口の写しも直す）', () => {
    const j = JSON.parse(fs.readFileSync(LIST, 'utf8'));
    assert.equal(shaNow(), j.files['cs-units-calc.js'], 'cs-units-calc.js が変わりました。' + MSG);
  });
}
