/* 通し試験（check/*_e2e.mjs）が、PR ごとの回か夜の回のどこかで必ず回ることの見張り（2026-12-24 新設・本人指示「毎晩回すようにする」）。
   どこでも回っていない試験は、画面が変わって落ちるようになっても誰も気づけない（2026-12-23 に2本見つかった）。
     A 通し試験は全部、PR ごと（flow-check.yml の run: の行）・夜（check/nightly-e2e.mjs）・回さない（理由つき）のどれか1つに入る
     B 回さない試験は決めた3本だけ（足す時は、ここも直す＝黙って外せない）
     C 毎晩の仕事（nightly-e2e.yml）があり、道具を呼んでいる。PR ごとの回（flow-check.yml）とは分けてある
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
  const wf = (n) => fs.readFileSync(path.join(ROOT, '.github/workflows', n), 'utf8');
  const YML = wf('flow-check.yml'), NIGHT = wf('nightly-e2e.yml');

  console.log('\n— A. 仕分け —');
  const pl = N.plan();
  const where = (n) => ['pr', 'night', 'skip'].filter((k) => pl[k].includes(n)).length;
  t('通し試験が見つかる（空振りしない）', pl.all.length >= 70 && pl.night.length > 0 && pl.pr.length > 0, [pl.all.length, pl.pr.length, pl.night.length]);
  t('どの通し試験も、PR ごと・夜・回さない のどれか1つに入る', pl.all.every((n) => where(n) === 1), pl.all.filter((n) => where(n) !== 1));
  t('PR ごとの回が、無い試験を呼んでいない', [...N.prNames(YML)].every((n) => pl.all.includes(n)), [...N.prNames(YML)].filter((n) => !pl.all.includes(n)));
  t('注記・段の名前に出てくるだけの試験は、回しているとは数えない',
    [...N.prNames('# node check/a_e2e.mjs\n  - name: b（check/b_e2e.mjs）\n    run: node check/c_e2e.mjs --shots x\n  - run: node check/d_e2e.mjs')].join() === 'c_e2e.mjs,d_e2e.mjs');
  t('回っていない書き方（ほかの命令の後ろの注記・失敗を無視）は、回しているとは数えない',
    N.prNames('    run: echo 休み # node check/a_e2e.mjs\n    run: node check/b_e2e.mjs || true\n    run: node check/c_e2e.mjs # 休み').size === 0);
  const runs = YML.split('\n').filter((l) => /^\s*(?:-\s+)?run:.*_e2e\.mjs/.test(l));
  t('PR ごとの回の run: の行は、どれも数えられる書き方', runs.length > 0 && runs.every((l) => N.prNames(l).size === 1), runs.filter((l) => N.prNames(l).size !== 1));
  t('PR ごとの回に、段を休む・失敗を無視する書き方が無い', !/continue-on-error|\|\| *true|if: *(?:false|\$\{\{ *false)/.test(YML));
  /* .gitignore は既定で全部除外。許可の行を足し忘れた試験は公開されず、GitHub のどの回にも入らない */
  const ig = require('child_process').spawnSync('git', ['check-ignore', '--no-index', '--stdin'], { cwd: ROOT, input: pl.all.map((n) => 'check/' + n).join('\n'), encoding: 'utf8' });
  if (ig.error || ig.status > 1) console.log('  ⏸ 省略: 公開の許可の行（git で確かめられない場所）');
  else t('どの通し試験も .gitignore の許可の行がある（足し忘れると GitHub で回らない）', ig.status === 1, ig.stdout.trim().split('\n'));
  t('渡す物を替えて回す試験（RUNS）は、夜に回す試験の名前', Object.keys(N.RUNS).every((n) => pl.night.includes(n)), Object.keys(N.RUNS));
  t('通所の無い架空の施設でも起動の試験を回す', N.commands(pl.night).some((c) => N.cmdText(c) === 'node check/facility_boot_e2e.mjs --profile check/fixtures/facility-profile.alt2f-nodc.mjs'));

  console.log('\n— B. 回さない試験 —');
  t('回さない試験は決めた3本だけ（落ちるからという理由で足さない）',
    Object.keys(N.SKIP).sort().join() === 'care_plan_nochange_e2e.mjs,cs_units_pixel_e2e.mjs,import_e2e.mjs', Object.keys(N.SKIP));
  t('どれにも理由があり、今もある試験で、PR ごとの回に無い', Object.keys(N.SKIP).every((n) => N.SKIP[n].length > 10 && pl.skip.includes(n)), pl.skip);

  console.log('\n— C. 毎晩の仕事 —');
  t('毎晩と、手で回す時に動く', /\n  schedule:\n(?:\s+#.*\n)*\s+- cron: '\d+ \d+ \* \* \*'/.test(NIGHT) && /\n  workflow_dispatch:/.test(NIGHT));
  t('PR では、通し試験・その材料・この道具を直した時だけ動く', /\n  pull_request:\n    branches: \[main\]\n    paths:\n      - 'check\/\*_e2e\.mjs'\n/.test(NIGHT)
    && ['check/nightly-e2e.mjs', 'check/lib.mjs', 'check/fixtures/**'].every((p) => NIGHT.includes("\n      - '" + p + "'\n")));
  t('道具を引数なしで（絞らない）、止める合図が届く形（exec）で呼ぶ・休まない・失敗を無視しない', /\n        run: exec node check\/nightly-e2e\.mjs(?: +#.*)?\n/.test(NIGHT) && !/continue-on-error|\|\| *true|if: *(?:false|\$\{\{ *false)/.test(NIGHT));
  const min = [...NIGHT.matchAll(/timeout-minutes: (\d+)/g)].map((m) => Number(m[1]));
  t('段の時間の上限が、仕事の上限より先に来る（「取り消し」でなく「失敗」として残す）', min.length === 2 && min[1] < min[0], min);
  t('写しの見比べの「切り替える前の確かめ」が見る flow-check.yml に、夜だけの試験を入れない', !/nightly-e2e/.test(YML)
    && /workflows\/flow-check\.yml\/runs/.test(fs.readFileSync(path.join(ROOT, 'shadow-check.js'), 'utf8')));

  console.log('\n— 手元で回す命令 —');
  const nm = ['kintai_a_e2e.mjs', 'kintai_ab_e2e.mjs', 'ab_e2e.mjs'];
  t('--only は、語なら含む物の全部・名前を丸ごと書けばその1本だけ', N.choose(nm, 'kintai').length === 2 && N.choose(nm, 'ab_e2e').join() === 'ab_e2e.mjs' && N.choose(nm, 'ab_e2e.mjs, kintai_a').join() === 'kintai_a_e2e.mjs,kintai_ab_e2e.mjs,ab_e2e.mjs' && N.choose(nm, 'zz').length === 0 && N.choose(nm, '').length === 0);
  t('落ちた時に出す命令で、その試験だけが選ばれる', pl.night.every((n) => N.choose(pl.night, N.againText({ name: n }).split('--only ')[1]).join() === n));

  console.log('\n— D. 落ちた時 —');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nightly-e2e-'));
  try {
    fs.mkdirSync(path.join(tmp, 'check'));
    const put = (n, s) => { fs.writeFileSync(path.join(tmp, 'check', n), s); return { name: n, args: [], id: n }; };
    const list = [put('ok_e2e.mjs', "console.log('合格')"), put('ng_e2e.mjs', "console.log('  ✗ だめ'); process.exit(1)"),
      put('err_e2e.mjs', "throw new Error('途中で落ちる')"), put('kill_e2e.mjs', "process.kill(process.pid, 'SIGKILL')"),
      /* 終わらない試験と、その試験が開いた別の物（ブラウザの代わり） */
      put('slow_e2e.mjs', "import { spawn } from 'node:child_process'; const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' }); console.log('子 ' + c.pid); setInterval(() => {}, 1000);"),
      /* 自分は合格で終わるが、別の組の物（Chromium と同じ形）に出力の口を渡したまま残す */
      put('hold_e2e.mjs', "import { spawn } from 'node:child_process'; const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'inherit', detached: true }); c.unref(); console.log('子 ' + c.pid);")];
    const at = Date.now();
    const r = await N.runAll(list, { root: tmp, jobs: 3, limit: 4000, drain: 1000 });
    const took = Date.now() - at;
    t('合格は合格・終了コード1・例外・途中で止まった・時間切れは不合格', r.map((x) => x.ok).join() === 'true,false,false,false,false,true', r.map((x) => [x.name, x.ok, x.why]));
    t('結果は渡した順で、出力と理由が残る', r[0].text.includes('合格') && r[1].text.includes('✗ だめ') && r[2].text.includes('途中で落ちる') && /時間切れ/.test(r[4].why), r.map((x) => x.why));
    t('別の組に残った物が出力の口を持ったままでも、待ち続けない', /子 \d+/.test(r[5].text) && took < 15000, took);
    try { process.kill(Number(/子 (\d+)/.exec(r[5].text)[1])); } catch (e) { /* もう終わっている */ }
    const pid = Number((/子 (\d+)/.exec(r[4].text) || [])[1]);
    const alive = () => { try { process.kill(pid, 0); return !/^\d+ \(.*\) Z/.test(fs.existsSync('/proc/' + pid + '/stat') ? fs.readFileSync('/proc/' + pid + '/stat', 'utf8') : ''); } catch (e) { return false; } };
    for (let i = 0; i < 20 && alive(); i++) await new Promise((s) => setTimeout(s, 100));
    t('時間切れの時は、その試験が開いた物も残さない', pid > 0 && !alive(), pid);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  console.log('\n結果: ' + pass + ' 合格 / ' + fail + ' 失敗');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
