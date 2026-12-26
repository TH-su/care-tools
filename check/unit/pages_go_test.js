/* 公開の「配ってよいか」の決め方（check/pages-go.mjs）と、公開の手順（pages.yml）がそれを使っていること（2026-12-26 本人指示）。
   実行: node check/unit/pages_go_test.js */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);

(async () => {
  const { decide } = await import(path.join(ROOT, 'check', 'pages-go.mjs'));
  t('main の先頭の版は配る（今配っている版が分からなくても）', decide({ got: A, head: A }).go === true && decide({ got: A, head: A, deployed: '' }).go === true);
  t('先頭でなくても、今配っている版より後なら配る（取り込みが続いても公開が進む）', decide({ got: B, head: C, deployed: A, cmp: 'ahead' }).go === true);
  t('今配っている版より前の版は配らない（古い版で上書きしない）', decide({ got: A, head: C, deployed: B, cmp: 'behind' }).go === false);
  t('今配っている版と同じ版は配らない', decide({ got: B, head: C, deployed: B, cmp: 'identical' }).go === false && decide({ got: B, head: C, deployed: B, cmp: 'ahead' }).go === false);
  t('枝が分かれている・前後が分からない時は配らない', decide({ got: B, head: C, deployed: A, cmp: 'diverged' }).go === false && decide({ got: B, head: C, deployed: A, cmp: '' }).go === false);
  t('今配っている版が分からない・形が違う時は、先頭でない版を配らない', decide({ got: B, head: C, deployed: '', cmp: 'ahead' }).go === false && decide({ got: B, head: C, deployed: '<html>404</html>', cmp: 'ahead' }).go === false);
  t('試験した版が分からない時は配らない', decide({ got: '', head: '' }).go === false);
  t('手動の配信（先頭が空）は今までどおり配る', decide({ got: A, head: '' }).go === true);

  const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
  t('公開の手順が同じ決め方を使う', y.includes('node check/pages-go.mjs --got "$got" --head "$now" --deployed "$dep" --cmp "$cmp"'));
  t('今配っている版の印を、配る中身に置く', /printf '%s\\n' "\$\(git rev-parse HEAD\)" > "\$RUNNER_TEMP\/site\/deployed-sha\.txt"/.test(y));
  t('印を置く段は、配ると決めた時だけ・中身を渡す段より前', y.indexOf('deployed-sha.txt"') > 0 && y.indexOf('deployed-sha.txt"') < y.indexOf('uses: actions/upload-pages-artifact'));
  t('公開は1つずつ（途中の公開を取りやめない）', /concurrency:\n  group: pages\n  cancel-in-progress: false/.test(y));
  console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
})();
