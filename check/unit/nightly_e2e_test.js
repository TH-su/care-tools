/* 通し試験（check/*_e2e.mjs）が、PR ごとの回か夜の回のどこかで必ず回ることの見張り（2026-12-24 新設・本人指示「毎晩回すようにする」）。
   どこでも回っていない試験は、画面が変わって落ちるようになっても誰も気づけない（2026-12-23 に2本見つかった）。
     A 通し試験は全部、PR ごと（flow-check.yml の run: の行）・夜（check/nightly-e2e.mjs）・回さない（理由つき）のどれか1つに入る
     B 回さない試験は決めた3本だけ（足す時は、ここも直す＝黙って外せない）
     C flow-check.yml に、毎晩と手で回す時だけの仕事があり、道具を呼んでいる
     D 落ちた・時間切れの試験があれば不合格になる（架空の小さな試験で実際に回す）
   実行: node check/unit/nightly_e2e_test.js */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

(async () => {
  const N = await import(pathToFileURL(path.join(ROOT, 'check', 'nightly-e2e.mjs')).href);
  const YML = fs.readFileSync(path.join(ROOT, '.github/workflows/flow-check.yml'), 'utf8');

  console.log('\n— A. 仕分け —');
  const pl = N.plan();
  const where = (n) => ['pr', 'night', 'skip'].filter((k) => pl[k].includes(n)).length;
  t('通し試験が見つかる（空振りしない）', pl.all.length >= 70 && pl.night.length > 0 && pl.pr.length > 0, [pl.all.length, pl.pr.length, pl.night.length]);
  t('どの通し試験も、PR ごと・夜・回さない のどれか1つに入る', pl.all.every((n) => where(n) === 1), pl.all.filter((n) => where(n) !== 1));
  t('PR ごとの回が、無い試験を呼んでいない', [...N.prNames(YML)].every((n) => pl.all.includes(n)), [...N.prNames(YML)].filter((n) => !pl.all.includes(n)));
  t('注記・段の名前に出てくるだけの試験は、回しているとは数えない',
    [...N.prNames('# node check/a_e2e.mjs\n  - name: b（check/b_e2e.mjs）\n    run: node check/c_e2e.mjs --shots x\n  - run: node check/d_e2e.mjs')].join() === 'c_e2e.mjs,d_e2e.mjs');
  t('渡す物を替えて回す試験（RUNS）は、夜に回す試験の名前', Object.keys(N.RUNS).every((n) => pl.night.includes(n)), Object.keys(N.RUNS));
  t('通所の無い架空の施設でも起動の試験を回す', N.commands(pl.night).some((c) => N.cmdText(c) === 'node check/facility_boot_e2e.mjs --profile check/fixtures/facility-profile.alt2f-nodc.mjs'));

  console.log('\n— B. 回さない試験 —');
  t('回さない試験は決めた3本だけ（落ちるからという理由で足さない）',
    Object.keys(N.SKIP).sort().join() === 'care_plan_nochange_e2e.mjs,cs_units_pixel_e2e.mjs,import_e2e.mjs', Object.keys(N.SKIP));
  t('どれにも理由があり、今もある試験で、PR ごとの回に無い', Object.keys(N.SKIP).every((n) => N.SKIP[n].length > 10 && pl.skip.includes(n)), pl.skip);

  console.log('\n— C. 毎晩の仕事 —');
  const job = (YML.split(/\n  nightly:\n/)[1] || '').split(/\n  [a-z][a-z-]*:\n/)[0];
  t('flow-check.yml は毎晩と手で回す時に動く', /\n  schedule:\n(?:\s+#.*\n)*\s+- cron: '\d+ \d+ \* \* \*'/.test(YML) && /\n  workflow_dispatch:/.test(YML));
  t('「夜だけの通し試験」は PR では動かない', /\n    if: github\.event_name != 'pull_request'\n/.test('\n' + job));
  t('道具を引数なしで呼ぶ（絞らない）・失敗を無視しない', /\n        run: node check\/nightly-e2e\.mjs\n/.test(job) && !/continue-on-error|\|\| true/.test(job));

  console.log('\n— D. 落ちた時 —');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-e2e-'));
  try {
    fs.mkdirSync(path.join(tmp, 'check'));
    const put = (n, s) => { fs.writeFileSync(path.join(tmp, 'check', n), s); return { name: n, args: [], id: n }; };
    const list = [put('ok_e2e.mjs', "console.log('合格')"), put('ng_e2e.mjs', "console.log('  ✗ だめ'); process.exit(1)"),
      put('err_e2e.mjs', "throw new Error('途中で落ちる')"), put('kill_e2e.mjs', "process.kill(process.pid, 'SIGKILL')"),
      /* 終わらない試験と、その試験が開いた別の物（ブラウザの代わり） */
      put('slow_e2e.mjs', "import { spawn } from 'node:child_process'; const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); console.log('子 ' + c.pid); setInterval(() => {}, 1000);")];
    const r = await N.runAll(list, { root: tmp, jobs: 3, limit: 4000 });
    t('合格は合格・終了コード1・例外・途中で止まった・時間切れは不合格', r.map((x) => x.ok).join() === 'true,false,false,false,false', r.map((x) => [x.name, x.ok, x.why]));
    t('結果は渡した順で、出力と理由が残る', r[0].text.includes('合格') && r[1].text.includes('✗ だめ') && r[2].text.includes('途中で落ちる') && /時間切れ/.test(r[4].why), r.map((x) => x.why));
    const pid = Number((/子 (\d+)/.exec(r[4].text) || [])[1]);
    const alive = () => { try { process.kill(pid, 0); return !/^\d+ \(.*\) Z/.test(fs.existsSync('/proc/' + pid + '/stat') ? fs.readFileSync('/proc/' + pid + '/stat', 'utf8') : ''); } catch (e) { return false; } };
    for (let i = 0; i < 20 && alive(); i++) await new Promise((s) => setTimeout(s, 100));
    t('時間切れの時は、その試験が開いた物も残さない', pid > 0 && !alive(), pid);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  console.log('\n結果: ' + pass + ' 合格 / ' + fail + ' 失敗');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
