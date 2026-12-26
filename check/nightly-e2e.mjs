/* check/nightly-e2e.mjs — PR ごとの回で回していない通し試験（check/*_e2e.mjs）を、夜にまとめて回す（2026-12-24 本人指示「毎晩回すようにする」）
 *
 *   node check/nightly-e2e.mjs                 … 全部を2本ずつ回す
 *   node check/nightly-e2e.mjs --list          … 回す試験と、回さない試験（理由つき）を出すだけ
 *   node check/nightly-e2e.mjs --only kintai   … 名前にその語がある試験だけ（, で並べられる。試験の名前を丸ごと書くと、その1本だけ）
 *   node check/nightly-e2e.mjs --jobs 4        … 同時に回す数（手元で急ぐ時）
 *
 * 回す試験は名前を並べず、フォルダから選ぶ:
 *   check/*_e2e.mjs のうち、PR ごとの回（.github/workflows/flow-check.yml の run: の行）に無く、下の SKIP にも無い物の全部。
 *   新しい通し試験を足した時、flow-check.yml に書かなければ、その日の夜から自動でここで回る（どこでも回らない試験を作らない）。
 *   名前が _e2e.mjs で終わらない物（check/facility-swap.mjs など）と、.gitignore の許可の行を足し忘れて公開されていない物は入らない。
 * 1本でも落ちたら終了コード1。落ちた試験の名前・手元で回す命令・終わりの30行をその場で出し、全部の出力は check/out/nightly/ に残す。
 * 落ちた試験の回し直しはしない（たまに落ちる試験を、合格に見せないため）。
 * GitHub では .github/workflows/nightly-e2e.yml が回す。落ちた時の夜の直し方は check/routine/nightly-fix.md。見張りは check/unit/nightly_e2e_test.js。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* 夜にも回せない試験と、その理由。落ちるからという理由では足さない（足すと見張りの試験が落ちて知らせる） */
export const SKIP = {
  'import_e2e.mjs': '非公開の care-backend の移行のファイルと PostgreSQL が要る（公開の GitHub の回には渡せない・手元で回す）',
  'cs_units_pixel_e2e.mjs': '前の版の画面と画素で比べる試験で、比べる元をその都度渡す必要がある（週間計画の単位の計算を直す時に手元で回す）',
  'care_plan_nochange_e2e.mjs': '直す前の画面と比べる試験で、比べる元をその都度渡す必要がある（週間計画・デイ利用表を直す時に手元で回す）',
};

/* 渡す物を替えて2回以上回す試験 */
export const RUNS = {
  'facility_boot_e2e.mjs': [[], ['--profile', 'check/fixtures/facility-profile.alt2f-nodc.mjs']],
  /* 全部を1回で回すと約10分で、1本の上限（10分）に掛かる。組を3つに分けて回す（3つで全部の組・組の名前は試験の頭の説明と同じ） */
  'appnav_e2e.mjs': [['--only', 'basic,single,role,menuonly,same,state,misc,outside'], ['--only', 'overlap,scroll'], ['--only', 'follow']],
};

/* PR ごとの回で回している試験の名前。run: の値が「node check/〇〇_e2e.mjs 引数」だけの行を数える。
 * 注記・段の名前・ほかの命令の後ろ・「|| true」付きは数えない（数えなければ夜に回るだけで、どこでも回らない方へは倒れない） */
export function prNames(yml) {
  const out = new Set();
  for (const line of String(yml).split('\n')) {
    const m = /^\s*(?:-\s+)?run:\s+node check\/([A-Za-z0-9_-]+_e2e\.mjs)(?:\s+[\w./=-]+)*\s*$/.exec(line);
    if (m) out.add(m[1]);
  }
  return out;
}

/* 全部の通し試験を、PR ごと・夜・回さない の3つに分ける */
export function plan(root = ROOT) {
  const all = fs.readdirSync(path.join(root, 'check')).filter((n) => n.endsWith('_e2e.mjs')).sort();
  const pr = prNames(fs.readFileSync(path.join(root, '.github/workflows/flow-check.yml'), 'utf8'));
  const has = (o, n) => Object.prototype.hasOwnProperty.call(o, n);
  return {
    all,
    pr: all.filter((n) => pr.has(n)),
    skip: all.filter((n) => !pr.has(n) && has(SKIP, n)),
    night: all.filter((n) => !pr.has(n) && !has(SKIP, n)),
  };
}

/* 回す命令の並び。渡す物の多い試験（時間のかかる物）を先にする */
export function commands(names) {
  const list = [];
  for (const n of names) (RUNS[n] || [[]]).forEach((args, i) => list.push({ name: n, args, id: n.replace(/\.mjs$/, '') + (i ? '-' + (i + 1) : ''), long: !!RUNS[n] }));
  return list.sort((a, b) => Number(b.long) - Number(a.long));
}

export const cmdText = (c) => ['node', 'check/' + c.name, ...c.args].join(' ');
/* 手元で回す命令。この道具を通して出すのは、文字の設定（下の LC_ALL）などを夜の回とそろえるため
 * （じかに回すと、文字の設定の無い機械では別の理由で落ちる試験がある） */
export const againText = (c) => 'node check/nightly-e2e.mjs --only ' + c.name.replace(/\.mjs$/, '');

/* --only の語で選ぶ。試験の名前を丸ごと書いた語は、その1本だけ */
export function choose(names, only) {
  const words = String(only).split(',').map((s) => s.trim().replace(/\.mjs$/, '')).filter(Boolean);
  const stem = (n) => n.replace(/\.mjs$/, '');
  return names.filter((n) => words.some((w) => (names.some((x) => stem(x) === w) ? stem(n) === w : n.includes(w))));
}

const DRAIN = 10000;   /* 止めた・終わった後に、出力の残りを待つ長さ（ミリ秒） */

/* 1本を回す。時間切れの時は、その試験と同じ組の物をまとめて止める。Chromium は別の組で動くが、試験が止まると数秒で自分で終わる */
function runOne(c, o) {
  return new Promise((resolve) => {
    const at = Date.now();
    const env = { ...process.env };
    /* 文字の設定の無い機械では、日本語のファイル名を扱う試験が落ちるため */
    if (process.platform === 'linux' && !env.LC_ALL && !/utf-?8/i.test(env.LANG || '')) env.LC_ALL = 'C.UTF-8';
    const p = spawn(process.execPath, [path.join('check', c.name), ...c.args], { cwd: o.root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');   /* 日本語の途中で切れて届いても化けないように */
    let text = '', late = false, done = false, drain = null;
    const stop = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch (e) { /* もう終わっている */ } };
    const timer = setTimeout(() => { late = true; stop(); }, o.limit);
    o.live.set(stop, c);
    const end = (code, why) => {
      if (done) return;
      done = true;
      clearTimeout(timer); clearTimeout(drain);
      stop();   /* 試験が閉じ忘れた物を残さない */
      o.live.delete(stop);
      resolve({ ...c, ok: code === 0 && !late, why: late ? '時間切れ（' + Math.round(o.limit / 1000) + '秒）' : why, sec: Math.round((Date.now() - at) / 1000), text });
    };
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    p.on('error', (e) => end(1, '始められない（' + e.message + '）'));
    const how = (code, sig) => (code === null ? '途中で止まった（' + sig + '）' : '終了コード ' + code);
    p.on('close', (code, sig) => end(code, how(code, sig)));
    /* 残った物が出力の口を持ったままだと close が来ない。試験が終わっていれば、少し待って先へ進む */
    p.on('exit', (code, sig) => { drain = setTimeout(() => { p.stdout.destroy(); p.stderr.destroy(); end(code, how(code, sig)); }, o.drain); });
  });
}

/* 並べて回す。答えは渡した順の結果 */
export async function runAll(list, { jobs = 2, limit = 10 * 60000, drain = DRAIN, root = ROOT, onDone = () => {} } = {}) {
  const live = new Map(), res = new Array(list.length);
  const bye = () => {
    /* 外から止められた時（段の時間の上限など）に、どの試験の途中だったかを残す */
    try { fs.writeSync(1, '\n途中で止められました。回っていた試験: ' + [...live.values()].map((c) => c.name).join('・') + '\n'); } catch (e) { /* 書けなくても、下で止める方を先に進める */ }
    for (const s of live.keys()) s();
    process.exit(130);
  };
  process.once('SIGINT', bye); process.once('SIGTERM', bye);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, list.length)) }, async () => {
    while (next < list.length) { const i = next++; res[i] = await runOne(list[i], { root, limit, drain, live }); onDone(res[i]); }
  }));
  process.removeListener('SIGINT', bye); process.removeListener('SIGTERM', bye);
  return res;
}

async function main() {
  const argv = process.argv.slice(2);
  const val = (k) => { const i = argv.indexOf(k); return i < 0 ? null : (argv[i + 1] || ''); };
  const pl = plan();
  const only = val('--only');
  const list = commands(only === null ? pl.night : choose(pl.night, only));
  console.log('通し試験 全部で' + pl.all.length + '本: PR ごとの回 ' + pl.pr.length + '本・夜の回 ' + pl.night.length + '本・回さない ' + pl.skip.length + '本');
  if (argv.includes('--list')) {
    for (const c of list) console.log('  夜  ' + cmdText(c));
    for (const n of pl.skip) console.log('  －  ' + n + ' … ' + SKIP[n]);
    return 0;
  }
  if (!list.length) { console.log('回す試験がありません（--only の語を確かめてください）'); return 2; }
  const jobs = val('--jobs') === null ? 2 : Number(val('--jobs'));
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 8) { console.log('--jobs は 1〜8 で指定してください'); return 2; }

  const outDir = path.join(ROOT, 'check/out/nightly');
  fs.mkdirSync(outDir, { recursive: true });
  const gh = !!process.env.GITHUB_ACTIONS;
  /* 落ちた試験の中身は、終わった時にその場で出す（後の試験の途中で止められても残るように） */
  const show = (r) => {
    console.log('\n— 落ちた試験: ' + cmdText(r) + '（' + r.why + '）');
    console.log('  手元で回す命令: ' + againText(r));
    /* 試験の出力を GitHub の命令（::set-output など）として読ませない */
    if (gh) console.log('::stop-commands::nightly-e2e-out');
    console.log(r.text.split('\n').filter((l) => /✗/.test(l)).slice(0, 20).join('\n'));
    console.log('  … 終わりの30行');
    console.log(r.text.trimEnd().split('\n').slice(-30).join('\n'));
    if (gh) { console.log('::nightly-e2e-out::'); console.log('::error title=夜だけの通し試験::check/' + r.name + ' が落ちました（手元で回す命令: ' + againText(r) + '）'); }
    console.log('');
  };
  const res = await runAll(list, { jobs, onDone: (r) => {
    fs.writeFileSync(path.join(outDir, r.id + '.txt'), r.text);
    console.log((r.ok ? '✓ ' : '✗ ') + cmdText(r) + '  ' + r.sec + '秒' + (r.ok ? '' : ' … ' + r.why));
    if (!r.ok) show(r);
  } });
  const bad = res.filter((r) => !r.ok);
  const sum = '夜だけの通し試験: ' + (res.length - bad.length) + ' 回合格 / ' + bad.length + ' 回不合格';
  console.log('\n' + sum);
  for (const r of bad) console.log('  ✗ ' + againText(r) + '  … ' + r.why);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['### ' + sum, '', '| 結果 | 命令 | 秒 |', '|---|---|---|',
      ...[...bad, ...res.filter((r) => r.ok)].map((r) => '| ' + (r.ok ? '合格' : '**不合格**（' + r.why + '）') + ' | `' + cmdText(r) + '` | ' + r.sec + ' |'),
      '', ...pl.skip.map((n) => '- 回さない: `' + n + '` … ' + SKIP[n]), ''].join('\n'));
  }
  return bad.length ? 1 : 0;
}

/* 終わりは exitCode で渡す（process.exit だと、長い出力の終わりが切れることがある） */
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = await main();
