/* 公開後の画面の確かめ（.github/workflows/live-check.yml・check/live-check.mjs）が、公開のたびに回り続けることの見張り（2026-12-26 新設・本人指示）。
   「公開」の名前や段の名前が変わると、何も言わずに回らなくなるため、名前のつながりを確かめる。ブラウザは使わない。
   実行: node check/unit/live_check_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const PUB = rd('.github/workflows/pages.yml'), WF = rd('.github/workflows/live-check.yml'), TOOL = rd('check/live-check.mjs');

const name = (/^name: (.+)$/m.exec(PUB) || [])[1];
t('「公開」の実行が終わると動く（名前が pages.yml と同じ）', !!name && WF.includes('  workflow_run:\n    workflows: ["' + name + '"]\n    types: [completed]\n'), name);
const step = (/select\(\.name == "([^"]+)"/.exec(WF) || [])[1];
t('配ったかを見る段の名前が pages.yml にある', !!step && PUB.includes('      - name: ' + step + '\n'), step);
t('公開した版を取り出して比べる', WF.includes('ref: ${{ needs.judge.outputs.sha || github.event.workflow_run.head_sha || github.sha }}'));
t('失敗を無視しない', !/continue-on-error|\|\| *true/.test(WF));
t('中身の違いを知らせるだけにするのは、PR の時だけ', /run: node check\/live-check\.mjs \$\{\{ github\.event_name == 'pull_request' && '--same warn' \|\| '' \}\}/.test(WF));
t('読むだけの権限で動く', /\npermissions:\n  contents: read\n  actions: read\n\n/.test(WF) && !/: write/.test(WF));
const pages = ['kintai-clock.html', 'kintai-self.html', 'kintai.html', 'payroll.html'];
t('打刻・自分の勤怠・勤怠管理・給与を開く', pages.every((p) => TOOL.includes("'" + p + "'") && fs.existsSync(path.join(ROOT, p))));
t('4つの画面と部品・架空の答えを直した PR でも、取り込む前に手元の画面で回る', ['kintai*', 'payroll*', 'su-*', 'check/fixtures/kintai.mjs', 'check/fixtures/payroll.mjs', 'check/lib.mjs'].every((p) => WF.includes("\n      - '" + p + "'\n")) && WF.includes('run: node check/live-check.mjs --local\n'));
t('公開サイトのほかへの通信を止める', TOOL.includes("r.request().url().startsWith(BASE + '/') ? r.continue() : r.abort()") && !TOOL.includes('SU_CHECK_LIVE_NET'));
t('分かっている横のはみ出しは決めた1つだけ（新しい崩れを通すために足さない）', TOOL.includes("const KNOWN_WIDE = { '勤怠管理（iPhone） settings': 24 };"));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
