/* check/nightly-e2e.mjs — PR ごとの回で回していない通し試験（check/*_e2e.mjs）を、夜にまとめて回す（2026-12-24 本人指示「毎晩回すようにする」）
 *
 *   node check/nightly-e2e.mjs                 … 全部を2本ずつ回す
 *   node check/nightly-e2e.mjs --list          … 回す試験と、回さない試験（理由つき）を出すだけ
 *   node check/nightly-e2e.mjs --only kintai   … 名前にその語がある試験だけ（, で並べられる）
 *   node check/nightly-e2e.mjs --jobs 4        … 同時に回す数（手元で急ぐ時）
 *
 * 回す試験は名前を並べず、フォルダから選ぶ:
 *   check/*_e2e.mjs のうち、PR ごとの回（.github/workflows/flow-check.yml の run: の行）に無く、下の SKIP にも無い物の全部。
 *   新しい通し試験を足した時、flow-check.yml に書かなければ、その日の夜から自動でここで回る（どこでも回らない試験を作らない）。
 * 1本でも落ちたら終了コード1。落ちた試験の名前・手元で回す命令・終わりの30行を出し、全部の出力は check/out/nightly/ に残す。
 * 落ちた試験の回し直しはしない（たまに落ちる試験を、合格に見せないため）。
 * GitHub では flow-check.yml の「夜だけの通し試験」が回す。落ちた時の夜の直し方は check/routine/nightly-fix.md。見張りは check/unit/nightly_e2e_test.js。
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
};

/* PR ごとの回で回している試験の名前（run: の行だけを見る。注記や段の名前に出てくるだけの物は数えない） */
export function prNames(yml) {
  const out = new Set();
  for (const line of String(yml).split('\n')) {
    if (!/^\s*(?:-\s+)?run:/.test(line)) continue;
    for (const m of line.matchAll(/check\/([A-Za-z0-9_-]+_e2e\.mjs)/g)) out.add(m[1]);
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

/* 1本を回す。時間切れの時は、その試験が開いたブラウザごと止める */
function runOne(c, o) {
  return new Promise((resolve) => {
    const at = Date.now();
    const env = { ...process.env };
    /* 文字の設定の無い機械では、日本語のファイル名を扱う試験が落ちるため */
    if (process.platform === 'linux' && !env.LC_ALL && !/utf-?8/i.test(env.LANG || '')) env.LC_ALL = 'C.UTF-8';
    const p = spawn(process.execPath, [path.join('check', c.name), ...c.args], { cwd: o.root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '', late = false, done = false;
    const stop = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch (e) { /* もう終わっている */ } };
    const timer = setTimeout(() => { late = true; stop(); }, o.limit);
    o.live.add(stop);
    const end = (code, why) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop();   /* 試験が閉じ忘れたブラウザを残さない */
      o.live.delete(stop);
      resolve({ ...c, ok: code === 0 && !late, why: late ? '時間切れ（' + Math.round(o.limit / 1000) + '秒）' : why, sec: Math.round((Date.now() - at) / 1000), text });
    };
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    p.on('error', (e) => end(1, '始められない（' + e.message + '）'));
    p.on('close', (code, sig) => end(code, code === null ? '途中で止まった（' + sig + '）' : '終了コード ' + code));
  });
}

/* 並べて回す。答えは渡した順の結果 */
export async function runAll(list, { jobs = 2, limit = 10 * 60000, root = ROOT, onDone = () => {} } = {}) {
  const live = new Set(), res = new Array(list.length);
  const bye = () => { for (const s of live) s(); process.exit(130); };
  process.once('SIGINT', bye); process.once('SIGTERM', bye);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, list.length)) }, async () => {
    while (next < list.length) { const i = next++; res[i] = await runOne(list[i], { root, limit, live }); onDone(res[i]); }
  }));
  process.removeListener('SIGINT', bye); process.removeListener('SIGTERM', bye);
  return res;
}

async function main() {
  const argv = process.argv.slice(2);
  const val = (k) => { const i = argv.indexOf(k); return i < 0 ? null : (argv[i + 1] || ''); };
  const pl = plan();
  const only = val('--only');
  const words = only === null ? null : only.split(',').map((s) => s.trim()).filter(Boolean);
  const list = commands(words ? pl.night.filter((n) => words.some((w) => n.includes(w))) : pl.night);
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
  const res = await runAll(list, { jobs, onDone: (r) => {
    fs.writeFileSync(path.join(outDir, r.id + '.txt'), r.text);
    console.log((r.ok ? '✓ ' : '✗ ') + cmdText(r) + '  ' + r.sec + '秒' + (r.ok ? '' : ' … ' + r.why));
  } });
  const bad = res.filter((r) => !r.ok);
  const gh = !!process.env.GITHUB_ACTIONS;
  for (const r of bad) {
    console.log('\n— 落ちた試験: check/' + r.name + '（' + r.why + '）');
    console.log('  手元で回す命令: ' + cmdText(r));
    /* 試験の出力を GitHub の命令（::set-output など）として読ませない */
    if (gh) console.log('::stop-commands::nightly-e2e-out');
    console.log(r.text.split('\n').filter((l) => /✗/.test(l)).slice(0, 20).join('\n'));
    console.log('  … 終わりの30行');
    console.log(r.text.trimEnd().split('\n').slice(-30).join('\n'));
    if (gh) { console.log('::nightly-e2e-out::'); console.log('::error title=夜だけの通し試験::check/' + r.name + ' が落ちました（手元で回す命令: ' + cmdText(r) + '）'); }
  }
  const sum = '夜だけの通し試験: ' + (res.length - bad.length) + ' 回合格 / ' + bad.length + ' 回不合格';
  console.log('\n' + sum);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['### ' + sum, '', '| 結果 | 命令 | 秒 |', '|---|---|---|',
      ...[...bad, ...res.filter((r) => r.ok)].map((r) => '| ' + (r.ok ? '合格' : '**不合格**（' + r.why + '）') + ' | `' + cmdText(r) + '` | ' + r.sec + ' |'),
      '', ...pl.skip.map((n) => '- 回さない: `' + n + '` … ' + SKIP[n]), ''].join('\n'));
  }
  return bad.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main());
