/* care-backend の受け口 kintai-shift-sync が写して使う3つのファイルの見張り（2026-12-04 新設・反証レビューの指摘 D）
   実行: node check/unit/kintai_vendor_hash_test.js（node --test でも動く）
   作り直し: node check/unit/kintai_vendor_hash_test.js --write … 今の3つのファイルの sha256 を check/kintai-vendor.json に書く
   守りたいこと:
     shift-symbols.js・kintai-calc.js・kintai-shift-plan.js の中身が変わったら落ちて、受け口の写しを同じ日に直すよう知らせる
     （受け口はこの3つの写しで画面の取り込みと同じ計算をする。こちらだけ直すと、画面と自動の反映で予定の行が食い違う）
   一覧の値は care-backend の supabase/functions/kintai-shift-sync/vendor/MANIFEST.json の files と同じ値にする。 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..');
const LIST = path.join(ROOT, 'check', 'kintai-vendor.json');
const FILES = ['shift-symbols.js', 'kintai-calc.js', 'kintai-shift-plan.js'];
const MSG = 'care-backend の受け口 kintai-shift-sync の写しを同じ日に更新する（tools/kintai-vendor-sync.mjs --write）。その後この一覧を直す';

function shaOf(f) { return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex'); }
function now() { const o = {}; FILES.forEach(function (f) { o[f] = shaOf(f); }); return o; }

if (process.argv.includes('--write')) {
  fs.writeFileSync(LIST, JSON.stringify({ about: 'care-backend の受け口 kintai-shift-sync が写す3つのファイルの sha256（vendor/MANIFEST.json の files と同じ値）', files: now() }, null, 2) + '\n');
  process.stdout.write('書きました: check/kintai-vendor.json\n');
} else {
  test('一覧は3つのファイルの名前と sha256 だけを持つ', () => {
    const j = JSON.parse(fs.readFileSync(LIST, 'utf8'));
    assert.deepEqual(Object.keys(j.files).sort(), FILES.slice().sort());
    FILES.forEach(function (f) { assert.match(j.files[f], /^[0-9a-f]{64}$/); });
  });
  test('3つのファイルの中身が一覧の sha256 と同じ（変わったら受け口の写しも直す）', () => {
    const j = JSON.parse(fs.readFileSync(LIST, 'utf8'));
    const cur = now();
    FILES.forEach(function (f) {
      assert.equal(cur[f], j.files[f], f + ' が変わりました。' + MSG);
    });
  });
}
