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
  t('先頭でなくても、main の上の版で、今配っている版より後なら配る（取り込みが続いても公開が進む）', decide({ got: B, head: C, deployed: A, cmp: 'ahead', anc: 'ahead' }).go === true);
  t('今配っている版より前の版は配らない（古い版で上書きしない）', decide({ got: A, head: C, deployed: B, cmp: 'behind', anc: 'ahead' }).go === false);
  t('今配っている版と同じ版は配らない', decide({ got: B, head: C, deployed: B, cmp: 'identical', anc: 'ahead' }).go === false && decide({ got: B, head: C, deployed: B, cmp: 'ahead', anc: 'ahead' }).go === false);
  t('枝が分かれている・前後が分からない時は配らない', decide({ got: B, head: C, deployed: A, cmp: 'diverged', anc: 'ahead' }).go === false && decide({ got: B, head: C, deployed: A, cmp: '', anc: 'ahead' }).go === false);
  t('今配っている版が分からない・形が違う時は、先頭でない版を配らない', decide({ got: B, head: C, deployed: '', cmp: 'ahead', anc: 'ahead' }).go === false && decide({ got: B, head: C, deployed: 'x', cmp: 'ahead', anc: 'ahead' }).go === false);
  t('main の上に無い版（作業中の枝）は、今配っている版より後でも配らない', decide({ got: B, head: C, deployed: A, cmp: 'ahead', anc: 'diverged' }).go === false && decide({ got: B, head: C, deployed: A, cmp: 'ahead', anc: '' }).go === false);
  t('試験した版が分からない時は配らない', decide({ got: '', head: '' }).go === false);
  t('main の先頭が読めない時は、試験から起きた回は配らず、手動の配信だけ配る', decide({ got: A, head: '' }).go === false && decide({ got: A, head: '', manual: '1' }).go === true);

  const y = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
  t('公開の手順が同じ決め方を使う', y.includes('node check/pages-go.mjs --got "$got" --head "$now" --deployed "$dep" --cmp "$cmp" --anc "$anc" --manual "$MANUAL"'));
  t('実行の題に試験した版の番号を出す（次の回と公開後の確かめが読む）', y.includes("\nrun-name: 公開 ${{ github.event.workflow_run.head_sha || github.sha }}\n"));
  t('今配っている版は実行の記録から読む（公開サイトの控えに頼らない）', /actions\/workflows\/pages\.yml\/runs\?status=success/.test(y) && y.includes('select((.name == "配る" or .name == "配る（もう一度）") and .conclusion == "success")') && y.includes("      - name: 配る\n") && y.includes("      - name: 配る（もう一度）\n") && !/github\.io/.test(y.split('jobs:')[1]) && /\n  actions: read\n/.test(y));
  t('決め方の部品が無い版（この直しより前の版）は、落とさずに配らない', /if \[ ! -f check\/pages-go\.mjs \]; then[\s\S]{0,300}go=0/.test(y));
  t('公開は1つずつ（途中の公開を取りやめない）', /concurrency:\n  group: pages\n  cancel-in-progress: false/.test(y));
  const w = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'live-check.yml'), 'utf8');
  t('公開後の確かめは、配った版（実行の題の番号）を取り出す', /DISPLAY_TITLE: \$\{\{ github\.event\.workflow_run\.display_title \}\}/.test(w) && w.includes('ref: ${{ needs.judge.outputs.sha || github.event.workflow_run.head_sha || github.sha }}'));
  console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
})();
