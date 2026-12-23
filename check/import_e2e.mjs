/* check/import_e2e.mjs — 全データの書き出しを、手元の使い捨ての試験用 DB に「戻す」試験（2026-10-26 新設・本人指示／代表者の決定）
 *
 *   node check/import_e2e.mjs [--backend <care-backend のパス>] [--carelog <care-log のパス>] [--upto 0024]
 *   （既定は ../care-backend・移行は全部。care-log は ../care-log か ../th-su/care-log があれば使う）
 *   --upto は、その番号までの移行だけを流す（0025 の前の古い export_begin() でも回ることを確かめる時）
 *
 * 本番の「戻す」機能は作らない（代表者の決定）。この道具は、書き出しの中身で本当に戻せるかを試験の中だけで確かめる。
 * ★2026-12-24（本人指示「戻しの試験を広げる」）: 今ある全部の表で確かめる。架空の行は、表ごとに手で書かず、表の形から自動で作る
 *   （import-seed.mjs）。表を足した時は、この試験に何も足さなくても、その表も戻せるかを確かめる。
 *   1. 素の PostgreSQL（initdb・pg_ctl・psql。PGBIN か /opt/homebrew/bin か PATH）で使い捨ての DB を立てる。
 *      care-backend の supabase/tests/run.sh と同じ土台・同じ順: 00_supabase_stub.sql → 真似（vault）→ fixtures/care-log → migrations →
 *      真似（cron・realtime）→ fixtures/care-log-late →（あれば）care-log のその後の移行。戻し先の DB は、同じ形の写し（template）で作る
 *      ★データの置き場は一時フォルダに作り、終わったら（失敗・Ctrl-C でも）止めて消す。TCP のポートは開けない（ソケットだけ・番号は空きを選ぶ）
 *      ★手元の表が本番と同じか（足りない表が無いか）を、care-backend の本番の形の控え（supabase/checks/schema-pin.json）と照らす。本番にはつながない
 *   2. 架空の事業者 A に、書き出しに入る全部の表へ架空の行を入れる（kv_entries は 4,500 行以上・大きな行の表で、分けて読むことも通す）。
 *      ほかの事業者 C にも同じだけ入れる（書き出しに混ざらないことを確かめるため）
 *   3. A の管理者（2段階認証まで＝aal2 の JWT の claims）として export_begin → export_page を全部 →
 *      画面と同じ組み立て（accounts-export.js の _buildFiles・su-export.js の zip を vm で読む）で ZIP →
 *      su-export-crypt.js で暗号化 → 復号（元の ZIP と1バイトも違わないこと）→ ZIP を開いて db/*.json と manifest.json を読む
 *   4. 別の空の DB（事業者 B を tenants に1行だけ足す）へ、superuser として db/*.json の行を入れる
 *      ・tenant_id は B に替える。列は JSON にある列だけ。identity の列は OVERRIDING SYSTEM VALUE。外部キーの順に入れる
 *      ・戻す時は表の利用者のトリガ（操作の記録・控え・更新者の印）を止める（pg_restore と同じ考え。外部キーの確かめは止めない）。
 *        確かめを後回しにする外部キーのある表は、トリガを動かし直す前に set constraints all immediate で確かめを済ませる（済ませないと止まる）
 *      ・書き出さない列（export_hidden＝合言葉・鍵の類）が NOT NULL の表は、その列だけ新しい値を入れて戻す（名前を結果に出す）
 *      ・同じ DB の中で戻すと、identity の番号（記録の表など）が A の行とぶつかるため、戻し先は別の DB にした
 *      ・行を入れた後、番号の続き（sequence）を戻した行の最大に合わせる（合わせないと、次の1行が前の番号とぶつかる）
 *   5. 表ごとに、B の件数と manifest の件数が一致することを確かめる。
 *      さらに B の各表の行を ZIP の db/<表>.json の行と、キーの列（private.export_keycols。無ければ全列）で突き合わせ、
 *      tenant_id・書き出さない列を除いた全列の値が一致することを確かめる（jsonb・text[]・改行・引用符・先頭が = の値を含む）。
 *      元の DB の A の行と、戻し先の B の行も直接比べる（書き出す時に値が欠けると、ZIP と戻し先の両方が同じように欠けて見つからないため）。
 *      突き合わせが空振りしていないことを、全部の表の全部の列の値を1つずつわざと変えて見つけられるかでも確かめる
 *      入れられなかった表・列は「名前と理由（SQLSTATE）」だけを出す。値は出さない。
 *   6. 戻した先の DB で、同じ管理者がもう一度書き出しを始められ、件数が同じになることを確かめる（ログインの許可・権限の決まりごと使える）
 *   7. 書き出しに入らない表・箱（スキーマ）は、理由つきの一覧（OUT_TABLES・OUT_SCHEMAS）にある物だけ。無い物が増えたら落ちて知らせる
 * export_begin の形: 0025 があれば export_begin(true, null)、0024 までなら古い export_begin()。どちらで回したかを出す。
 * 外への通信はしない。データはすべて架空（実名・実在の値は使わない）。
 * ★SUPABASE_DB_URL（Supabase CLI のローカル DB）での実行は、戻し先の別の DB を作れないため、この版では扱わない。
 */
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from './lib.mjs';
import { loadCrypt } from './export-decrypt.mjs';
import { seedAll } from './import-seed.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const backend = path.resolve(args.backend && args.backend !== 'true' ? String(args.backend) : path.join(repoDir, '..', 'care-backend'));
const SB = path.join(backend, 'supabase');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 400))); }
}

/* ── PostgreSQL の道具 ── */
function findBin() {
  const c = [process.env.PGBIN, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean);
  try { c.push(fs.readdirSync('/usr/lib/postgresql').sort().reverse().map((v) => '/usr/lib/postgresql/' + v + '/bin')[0]); } catch (e) { /* 無ければ次 */ }
  for (const d of c) if (d && fs.existsSync(path.join(d, 'pg_ctl')) && fs.existsSync(path.join(d, 'initdb')) && fs.existsSync(path.join(d, 'psql'))) return d;
  return '';
}
function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

if (process.env.SUPABASE_DB_URL) {
  console.log('SUPABASE_DB_URL での実行はこの版では扱いません（戻し先の別の DB を作れないため）。素の PostgreSQL で回してください。');
  process.exit(2);
}
if (!fs.existsSync(path.join(SB, 'migrations')) || !fs.existsSync(path.join(SB, 'tests', '00_supabase_stub.sql'))) {
  console.log('care-backend が見つかりません: ' + backend + '（--backend で指定してください）');
  process.exit(2);
}
const BIN = findBin();
if (!BIN) { console.log('PostgreSQL（initdb・pg_ctl・psql）が見つかりません。PGBIN で bin のフォルダを指定してください。'); process.exit(2); }

const UPTO = args.upto && args.upto !== 'true' ? String(args.upto) : '';
if (UPTO && !/^\d{4}$/.test(UPTO)) { console.log('--upto は4桁の番号で指定してください（例 0024）'); process.exit(2); }
const MIGS = fs.readdirSync(path.join(SB, 'migrations')).filter((f) => /^\d{4}_.*\.sql$/.test(f) && (!UPTO || f.slice(0, 4) <= UPTO)).sort();
const lastMig = MIGS[MIGS.length - 1] || '';
const FIX = path.join(SB, 'tests', 'fixtures');
const sqlIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dir, f)) : []);
const CARELOG = sqlIn(path.join(FIX, 'care-log'));
/* 全部の移行を流す時だけ、土台の後のケアログの移行も流す（--upto の古い形では、まだ土台に合わない） */
const LATE = UPTO ? [] : sqlIn(path.join(FIX, 'care-log-late'));
const carelogDir = args.carelog && args.carelog !== 'true' ? path.resolve(String(args.carelog))
  : ['care-log', 'th-su/care-log'].map((d) => path.join(repoDir, '..', d)).find((d) => fs.existsSync(path.join(d, 'supabase', 'migrations'))) || '';
const lateLast = LATE.length ? path.basename(LATE[LATE.length - 1]).slice(0, 4) : '';
/* care-backend にまだ写していない、その後のケアログの移行（care-log の写しがある時だけ） */
const AFTER = LATE.length && carelogDir ? sqlIn(path.join(carelogDir, 'supabase', 'migrations')).filter((f) => /^\d{4}_/.test(path.basename(f)) && path.basename(f).slice(0, 4) > lateLast) : [];

/* データの置き場（ソケットの名前の長さの上限 約104字のため、Mac は短い /tmp の下に作る） */
const base = process.platform === 'darwin' ? '/tmp' : os.tmpdir();
const WORK = fs.mkdtempSync(path.join(base, 'su-import-e2e-'));
const DATA = path.join(WORK, 'db');
/* PostgreSQL は root では起動できない。root で回した時（クラウドの環境）は、run.sh と同じく postgres の利用者で起動する */
const ROOT = typeof process.getuid === 'function' && process.getuid() === 0;
if (ROOT) spawnSync('chown', ['postgres', WORK]);
const server = (tool, a, o) => (ROOT ? spawnSync('runuser', ['-u', 'postgres', '--', path.join(BIN, tool), ...a], o) : spawnSync(path.join(BIN, tool), a, o));
let started = false;
function cleanup() {
  if (started) { server('pg_ctl', ['-D', DATA, '-m', 'immediate', 'stop'], { stdio: 'ignore', env: PGENV }); started = false; }
  try { fs.rmSync(WORK, { recursive: true, force: true }); } catch (e) { /* 消せなかった時は下で知らせる */ }
}
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('SIGTERM', () => { cleanup(); process.exit(143); });

let PORT = 0;
/* Mac の PostgreSQL は、ロケールの指定が無いと起動の途中で止まる（postmaster became multithreaded）。run.sh と同じく LC_ALL を決めて渡す */
const PGENV = Object.assign({}, process.env, { LC_ALL: process.env.PG_LC_ALL || 'en_US.UTF-8', LANG: process.env.PG_LC_ALL || 'en_US.UTF-8' });
/* psql に SQL を渡して結果の文字を受け取る。失敗の時は SQLSTATE だけを返す（値の入りうる文は出さない） */
function psql(db, sql, { allowFail = false } = {}) {
  const file = path.join(WORK, 'q.sql');
  fs.writeFileSync(file, '\\set VERBOSITY sqlstate\n' + sql);
  const r = spawnSync(path.join(BIN, 'psql'), ['-h', WORK, '-p', String(PORT), '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-q', '-X', '-At', '-f', file],
    { encoding: 'utf8', maxBuffer: 1 << 28, env: PGENV });
  fs.rmSync(file, { force: true });
  if (r.status !== 0) {
    const st = (/ERROR:\s+([0-9A-Z]{5})/.exec(r.stderr || '') || [])[1] || ('終了コード ' + r.status);
    if (allowFail) return { error: st };
    throw new Error('SQL が失敗しました（' + st + '）');
  }
  return allowFail ? { out: r.stdout } : r.stdout;
}
function psqlFile(db, file, transform) {
  let sql = fs.readFileSync(file, 'utf8');
  if (transform) sql = transform(sql);
  try { psql(db, sql); } catch (e) { throw new Error(path.basename(file) + ': ' + e.message); }
}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
/* JSON を SQL の文字にする（ドル記号の囲みの印は、中身に出てこない物を選ぶ） */
function dollar(s) {
  let tag = 'j';
  while (s.includes('$' + tag + '$')) tag += 'x';
  return '$' + tag + '$' + s + '$' + tag + '$';
}

/* ── 架空のデータ ── */
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';
const C = '00000000-0000-4000-8000-0000000000c3';
const ADMIN = 'a-admin@example.com';
const SUB = '00000000-0000-4000-8000-00000000a0a0';
const CLAIMS = JSON.stringify({
  sub: SUB, email: ADMIN, role: 'authenticated', aal: 'aal2',
  amr: [{ method: 'oauth', timestamp: 1 }, { method: 'totp', timestamp: 2 }],
  app_metadata: { provider: 'google' }
});
/* 手で書くのは、管理者・分けて読むための行・崩れやすい値の行だけ。ほかの全部の表・全部の列は import-seed.mjs が表の形から作る */
const SEED = `
-- run.sh と同じく、0017 の古い版の画面の書き込みの拒否は外す（この試験は日データに版の印を付けない）
update private.app_settings set value = '0' where key = 'ws_min_app_ver';
insert into public.tenants (id, name) values ('${A}', '試験用 戻す元の事業者'), ('${C}', '試験用 ほかの事業者');
insert into public.allowed_accounts (email, tenant_id, role, label, is_active) values
  ('${ADMIN}', '${A}', 'admin', '架空の管理者', true),
  ('a-office@example.com', '${A}', 'office', '架空の事務所', true),
  ('a-field@example.com', '${A}', 'field', '=架空の現場', true);
insert into public.kv_entries (tenant_id, key, rev, data)
  select '${A}', 'wsday_' || to_char(date '2000-01-01' + i, 'YYYY-MM-DD'), i, jsonb_build_object('n', i, '名前', '架空 ' || i, '改行', E'a\\nb', '並び', jsonb_build_array(i, null))
    from generate_series(0, 4496) i;
insert into public.kv_entries (tenant_id, key, data) values
  ('${A}', 'care_schedule_v2', '{"名前":"試験 太郎","値":[1,2,3],"改行":"1行目\\n2行目","引用":"\\"a\\",b"}'),
  ('${A}', 'ws_weekly_master_v1', '{"空":null,"数":1.5}'),
  ('${A}', 'wsday_2026-10-01', '{}');
insert into public.master_residents (tenant_id, source_id, name, kana, room, active, target_apps, discharge_date) values
  ('${A}', 'X001', '試験 花子', 'しけん はなこ', '101', true,  array['a','b,c'], '2026-01-02'),
  ('${A}', 'X002', '=1+1',      '',             '',    false, '{}',           null);
`;

/* 1回で返す量の上限（0083・約 2MB）で分けて読む所を通す行（1行 約 72 万バイト × 5） */
const SEED_BIG = `insert into public.kv_history (tenant_id, key, rev, data)
  select '${A}', 'care_schedule_v2', i, jsonb_build_object('n', i, '長い文', repeat('架空', 120000)) from generate_series(1, 5) i;`;
/* 専用の関数で中の形まで確かめる列の見本（表の形だけからは作れない物だけを書く） */
const HINTS = {
  'geno_fam_proposals.items': [[{ before: { name: '架空 花子', relation: '長女' },
    after: { name: '架空 花子', relation: '長女', phone: '000-0000-0000', kp: true, contactOrder: '1', contactTime: '夜', contactMethod: '電話' } }]]
};
/* 書き出しに入らない物と理由。ここに無い表・箱が増えたら、この試験が落ちて知らせる（書き出しに入れるか、理由を書いて足すかを決める） */
const OUT_TABLES = [[/^payroll_/, '給与（書き出しに入れない決まり・控えは毎晩別に取る）']];
const OUT_SCHEMAS = {
  private: '設定・合言葉の類・回数の控え（書き出しの説明書きに「入っていない」と書いてある）',
  mode_mark: '切り替えの印',
  kitchen: '厨房アプリ（控えは毎晩別に取る）', kitchen_private: '厨房アプリ（控えは毎晩別に取る）',
  voice: '話して残すの録音と下書き（決めた日数で消す・控えに残さない決まり）'
};

/* ── 画面と同じ ZIP の組み立て（su-export.js・accounts-export.js を vm で読む）── */
function loadBuilder() {
  const b = { TextEncoder, TextDecoder, Uint8Array, Uint32Array, DataView, ArrayBuffer, JSON, Object, Array, Math, Date, Promise, setTimeout, clearTimeout };
  b.window = b; b.globalThis = b;
  vm.createContext(b);
  vm.runInContext(fs.readFileSync(path.join(repoDir, 'su-export.js'), 'utf8'), b);
  vm.runInContext(fs.readFileSync(path.join(repoDir, 'accounts-export.js'), 'utf8'), b);
  return b;
}
/* ZIP を読む（中央ディレクトリから・stored だけ。su-export.js は圧縮しない） */
function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIP の終わりの印がありません');
  const n = dv.getUint16(e + 10, true), cdOff = dv.getUint32(e + 16, true);
  const out = {}; let p = cdOff;
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl));
    if (method !== 0) throw new Error('圧縮された中身は読めません');
    const lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true);
    out[name] = buf.subarray(lo + 30 + lnl + lel, lo + 30 + lnl + lel + size);
    p += 46 + nl + el + cl;
  }
  return out;
}

/* 書き出しに入る表だけ（給与のように、tenant_id があっても書き出さない表は除く） */
const TEN_TABLES_SQL = `select t.table_name from information_schema.tables t
 where t.table_schema = 'public' and t.table_type = 'BASE TABLE' and private.export_scope(t.table_name::text) = 'tenant' order by 1;`;

/* キーを並べ替えた JSON の文字（jsonb の並びの違いで食い違いにしない） */
const canon = (v) => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' :
  (v && typeof v === 'object') ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
/* 1つの表の行どうしを、キーの列（無ければ全列）で合わせて全列を比べる。値は返さない（件数と列の名前だけ） */
function diffRows(zRows, bRows, keys, drop) {
  const strip = (r) => { const o = {}; Object.keys(r).forEach((k) => { if (!drop.includes(k)) o[k] = r[k]; }); return o; };
  const keyOf = (r) => (keys ? canon(keys.map((k) => r[k])) : canon(r));
  const bm = new Map();
  for (const r of bRows.map(strip)) { const k = keyOf(r); (bm.get(k) || bm.set(k, []).get(k)).push(r); }
  let missing = 0, diff = 0, compared = 0; const cols = new Set();
  for (const r of zRows.map(strip)) {
    const list = bm.get(keyOf(r));
    if (!list || !list.length) { missing++; continue; }
    const b2 = list.shift(); let rowDiff = false;
    for (const c of new Set([...Object.keys(r), ...Object.keys(b2)])) if (canon(r[c]) !== canon(b2[c])) { cols.add(c); rowDiff = true; }
    if (rowDiff) diff++;
    compared++;
  }
  const extra = [...bm.values()].reduce((s, l) => s + l.length, 0);
  return { ok: !missing && !extra && !diff, compared, text: [missing ? 'B に無い行 ' + missing : '', extra ? 'ZIP に無い行 ' + extra : '',
    diff ? '値が違う行 ' + diff + '・列 ' + [...cols].join('・') : ''].filter(Boolean).join('／') };
}

let dbLabel = '';
const report = { restored: [], notRestored: [], remade: [], skipped: [], emptyCols: [] };
try {
  console.log('土台: 素の PostgreSQL（' + BIN + '）＋ Supabase の真似（00_supabase_stub.sql）');
  console.log('care-backend: ' + backend + '（移行 ' + MIGS.length + ' 本・最後は ' + lastMig + '）');
  if (LATE.length) console.log('ケアログの移行: 写し ' + (CARELOG.length + LATE.length) + ' 本（' + lateLast + ' まで）' + (AFTER.length ? '＋ care-log の続き ' + AFTER.length + ' 本（' + path.basename(AFTER[AFTER.length - 1]).slice(0, 4) + ' まで）' : ''));
  const init = server('initdb', ['-D', DATA, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8'], { encoding: 'utf8', env: PGENV });
  if (init.status !== 0) {
    const init2 = server('initdb', ['-D', DATA, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--no-locale'], { encoding: 'utf8', env: PGENV });
    if (init2.status !== 0) throw new Error('initdb に失敗しました');
  }
  PORT = await freePort();
  const st = server('pg_ctl', ['-D', DATA, '-o', `-p ${PORT} -k ${WORK} -c listen_addresses=''`, '-l', path.join(WORK, 'log'), '-w', 'start'], { encoding: 'utf8', env: PGENV, stdio: ['ignore', 'ignore', 'ignore'] });
  if (st.status !== 0) {
    let why = '';
    try { why = (/(FATAL|LOG):\s+(.*)/.exec(fs.readFileSync(path.join(WORK, 'log'), 'utf8').split('\n').filter((l) => /FATAL/.test(l)).pop() || '') || [])[2] || ''; } catch (e) { /* 記録が無い */ }
    throw new Error('PostgreSQL を起動できませんでした' + (why ? '（' + why.slice(0, 200) + '）' : ''));
  }
  started = true;

  /* 移行を流す（run.sh と同じ順）。戻し先は、行を入れる前の DB の写し（役割はクラスタで1つなので、2回流すと役割を作る移行が重なる） */
  const has = (name) => psql('postgres', `select to_regclass(${q(name)}) is not null;`).trim() === 't';
  const noCron = (s) => s.replace(/^create extension if not exists pg_cron with schema pg_catalog;$/gm, '');
  const stub = (f) => { if (fs.existsSync(path.join(FIX, f))) psqlFile('postgres', path.join(FIX, f)); };
  psqlFile('postgres', path.join(SB, 'tests', '00_supabase_stub.sql'));
  if (!has('vault.secrets')) stub('vault_stub.sql');
  for (const f of CARELOG) psqlFile('postgres', f);
  for (const f of MIGS) psqlFile('postgres', path.join(SB, 'migrations', f));
  if (LATE.length) {
    stub('cron_stub.sql');
    if (!has('realtime.messages')) stub('realtime_stub.sql');
    for (const f of LATE) psqlFile('postgres', f, noCron);
    stub('carelog_member_only_initplan.sql'); stub('carelog_role_checks_initplan.sql');
    for (const f of AFTER) psqlFile('postgres', f, noCron);
  }
  psql('template1', 'create database restore template postgres;');
  const nargs = psql('postgres', "select string_agg(pronargs::text, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'export_begin';").trim();
  const v25 = nargs === '2';
  dbLabel = v25 ? '0025（export_begin(p_encrypted, p_plain_reason)）で回した' : (nargs === '0' ? '0024 まで（古い export_begin()）で回した' : '');
  if (!dbLabel) throw new Error('export_begin の形が分かりません（引数の数 ' + nargs + '）');
  console.log('DB の版: ' + dbLabel + '（移行の最後 ' + lastMig + '）');

  if (!UPTO) {
    console.log('\n— 0. 手元の表が本番と同じか（care-backend の本番の形の控え）—');
    const pinFile = path.join(SB, 'checks', 'schema-pin.json');
    const pinTool = path.join(backend, 'tools', 'schema-pin.mjs');
    if (!fs.existsSync(pinFile) || !fs.existsSync(pinTool)) t('本番の形の控え（schema-pin.json）がある', false, 'care-backend を最新にしてください');
    else {
      const pin = JSON.parse(fs.readFileSync(pinFile, 'utf8')).objs;
      const here = JSON.parse(psql('postgres', "set search_path = '';\n" + (await import(pathToFileURL(pinTool).href)).prodSql()).trim()).objs;
      const tbl = (o) => Object.keys(o).filter((k) => o[k] && o[k].k === 'r' && /^public\./.test(k));
      const lack = tbl(pin).filter((k) => !here[k]), cols = tbl(pin).filter((k) => here[k] && here[k].col !== pin[k].col), more = tbl(here).filter((k) => !pin[k]);
      t('本番の public の表 ' + tbl(pin).length + ' が、手元に全部ある', tbl(pin).length > 0 && lack.length === 0, lack.join('、'));
      console.log('    列の形が本番の控えと違う表: ' + (cols.length ? cols.join('、') + '（まだ本番に流していない移行か、手元に写しの無い移行の分）' : 'なし'));
      console.log('    手元にだけある表（まだ本番に流していない移行の分）: ' + (more.length ? more.join('、') : 'なし'));
    }
  }

  console.log('\n— 1. 架空の事業者 A に、書き出しに入る全部の表へ行を入れる —');
  psql('postgres', SEED);
  const tenTables = psql('postgres', TEN_TABLES_SQL).trim().split('\n').filter(Boolean);
  const cap2mb = MIGS.some((f) => f.slice(0, 4) === '0083');
  const seeded = seedAll({ sql: (s) => psql('postgres', s), dollar, tenants: [A, C], only: tenTables, hints: HINTS });
  if (cap2mb) psql('postgres', SEED_BIG);
  t('書き出しに入る ' + tenTables.length + ' 表すべてに、架空の行を作って入れた（A と、ほかの事業者 C）', seeded.tables === tenTables.length && seeded.failed.length === 0, seeded.failed.join('、'));
  t('値を作れない列が無い（新しい書き方の決まりが増えたら import-seed.mjs の候補を足す）', seeded.noValue.length === 0, seeded.noValue.join('、'));
  t('どの行でも空のままの列が無い（' + seeded.cols + ' 列すべてで値の戻りを確かめられる）', seeded.blank.length === 0, seeded.blank.join('、'));
  const countOf = (db, tenant) => JSON.parse(psql(db, 'select jsonb_object_agg(x.t, x.n) from (' + tenTables.map((n) =>
    `select ${q(n)} as t, (select count(*) from public."${n}" where tenant_id = '${tenant}') as n`).join(' union all ') + ') x;').trim());
  const cnt = countOf('postgres', A), cntC = countOf('postgres', C);
  const empty = tenTables.filter((n) => !(cnt[n] > 0) || !(cntC[n] > 0));
  t('数え直しても、' + tenTables.length + ' 表すべてに A と C の行がある', empty.length === 0, empty.join('、'));
  t('kv_entries は手で入れた 4,500 行＋作った行（2000 行ずつ3回に分けて読む）', cnt.kv_entries === 4500 + seeded.rows.kv_entries && cnt.kv_entries < 6000, cnt.kv_entries);

  console.log('\n— 2. A の管理者（aal2）として書き出す —');
  const asAdmin = (db, sql) => psql(db, `select set_config('request.jwt.claims', ${q(CLAIMS)}, false);\nset role authenticated;\n` + sql).trim().split('\n').pop();
  const begin = v25 ? 'select public.export_begin(true, null)::text;' : 'select public.export_begin()::text;';
  const b = JSON.parse(asAdmin('postgres', begin));
  t('export_begin が書き出しの番号と表の一覧を返す', b && b.run_id && Array.isArray(b.tables) && b.tables.length > 0 && b.tenant_id === A, b && Object.keys(b));
  if (v25) {
    const rec = psql('postgres', `select encrypted::text || '|' || coalesce(plain_reason, '(null)') from public.export_runs where id = ${Number(b.run_id)};`).trim();
    t('記録: 暗号化する（encrypted = true・理由は null）', rec === 'true|(null)', rec);
  }
  const data = {}, pagesOf = {}; let biggest = 0;
  for (const tb of b.tables) {
    const rows = []; let after = null; let n = 0;
    for (;;) {
      const r = JSON.parse(asAdmin('postgres', `select public.export_page(${Number(b.run_id)}, ${q(tb.name)}, ${after == null ? 'null' : q(JSON.stringify(after)) + '::jsonb'}, 2000)::text;`));
      if (r.rows.length > 1) biggest = Math.max(biggest, Buffer.byteLength(JSON.stringify(r.rows)));
      for (const x of r.rows) rows.push(x);
      n++;
      after = r.next;
      if (after == null) break;
      if (n > 1000) throw new Error('読み終わりません: ' + tb.name);
    }
    data[tb.name] = rows; pagesOf[tb.name] = n;
  }
  t('kv_entries は 3 回に分けて読んだ', pagesOf.kv_entries === 3, pagesOf.kv_entries);
  if (cap2mb) t('大きな行の表（kv_history）は、行の数ではなく量の上限（約 2MB）で分けて読んだ', pagesOf.kv_history >= 2 && biggest <= 2100000, pagesOf.kv_history + ' 回・1回の最大 ' + biggest);
  const shared = b.tables.filter((x) => x.scope === 'shared').map((x) => x.name);
  t('表ごとの件数: export_page で受け取った数 = export_begin が数えた数', b.tables.every((x) => data[x.name].length === x.count),
    b.tables.filter((x) => data[x.name].length !== x.count).map((x) => x.name));
  const wrong = b.tables.filter((x) => x.scope === 'tenant' && (!data[x.name].length || data[x.name].some((r) => r.tenant_id !== A))).map((x) => x.name);
  t('書き出した行は全部 A の行で、ほかの事業者 C の行が混ざらない（' + tenTables.length + ' 表）', wrong.length === 0 && tenTables.every((n) => data[n]), wrong.join('、'));

  if (!UPTO) {
    console.log('\n— 2b. 書き出しに入らない表・箱 —');
    const inside = new Set(b.tables.map((x) => x.name));
    const rest = psql('restore', `select t.table_name || '|' || exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t.table_name and c.column_name = 'tenant_id')
      from information_schema.tables t where t.table_schema = 'public' and t.table_type = 'BASE TABLE' order by 1;`).trim().split('\n').map((l) => l.split('|')).filter(([n]) => !inside.has(n));
    const unknown = [];
    for (const [n, ten] of rest) {
      const why = OUT_TABLES.find(([re]) => re.test(n));
      /* 事業者の印が無く、移行を流しただけで行が入っている表＝移行が入れる辞書（戻し先でも移行で入る） */
      const dict = !why && ten === 'false' && psql('restore', `select exists (select 1 from public."${n}");`).trim() === 't';
      if (!why && !dict) unknown.push(n);
      else if (dict) console.log('    ' + n + ' … 移行が入れる辞書（書き出さなくても、移行を流せば入る）');
    }
    for (const [re, why] of OUT_TABLES) console.log('    ' + rest.filter(([n]) => re.test(n)).length + ' 表（' + String(re) + '）… ' + why);
    t('書き出しに入らない public の表は、理由の分かっている物だけ', unknown.length === 0, unknown.join('、'));
    const sch = psql('restore', `select n.nspname || '|' || count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname !~ '^pg_'
      and n.nspname not in ('public', 'information_schema', 'auth', 'cron', 'realtime', 'vault', 'storage', 'extensions') group by n.nspname order by 1;`).trim().split('\n').filter(Boolean).map((l) => l.split('|'));
    sch.forEach(([n, c]) => console.log('    箱 ' + n + '（' + c + ' 表）… ' + (OUT_SCHEMAS[n] || '理由の書いていない箱')));
    t('書き出しに入らない箱（スキーマ）は、理由の分かっている物だけ', sch.every(([n]) => OUT_SCHEMAS[n]), sch.filter(([n]) => !OUT_SCHEMAS[n]).map(([n]) => n).join('、'));
  }

  console.log('\n— 3. 画面と同じ形の ZIP → 暗号化 → 復号 → 開く —');
  const W = loadBuilder();
  const files = W.SUAccountsExport._buildFiles(b, data, [], false);
  const zip = W.SUExport.zip(files, new Date(b.started_at));
  const X = loadCrypt();
  const PASS = 'kakuu-import-0001';   // 架空
  /* 画面と同じく、ZIP の部品の並び（zipParts）をそのまま区切りごとに暗号にする。区切りは小さくして（64KiB）区切りの多いファイルにする */
  const sealed = Buffer.concat((await X.encrypt(W.SUExport.zipParts(files, new Date(b.started_at)), PASS, { chunkSize: 64 * 1024 })).map((c) => Buffer.from(c)));
  const opened = new Uint8Array(Buffer.concat((await X.decrypt(sealed, PASS)).map((c) => Buffer.from(c))));
  t('暗号化して戻した ZIP は、元の ZIP と1バイトも違わない（' + Math.round(zip.length / 1024) + ' KB）', Buffer.from(opened).equals(Buffer.from(zip)), opened.length);
  const z = unzip(opened);
  const man = JSON.parse(new TextDecoder().decode(z['manifest.json']));
  const json = {};
  for (const name of Object.keys(z)) {
    const m = /^db\/([A-Za-z0-9_]+)\.json$/.exec(name);
    if (m) json[m[1]] = JSON.parse(new TextDecoder().decode(z[name]));
  }
  t('ZIP の db/*.json は目録（manifest）の表と同じ数・同じ名前', Object.keys(json).sort().join(',') === man.db.map((d) => d.table).sort().join(','), Object.keys(json).length);

  console.log('\n— 4. 空の事業者 B（別の DB）へ戻す —');
  psql('restore', `insert into public.tenants (id, name) values ('${B}', '試験用 戻し先の事業者');`);
  /* 列の情報（戻し先の DB）: identity・生成列・NOT NULL で既定値なし */
  const colInfo = JSON.parse(psql('restore', `select coalesce(jsonb_object_agg(table_name, cols), '{}') from (
     select c.table_name, jsonb_agg(jsonb_build_object('name', c.column_name, 'identity', c.is_identity = 'YES', 'generated', c.is_generated = 'ALWAYS',
              'required', c.is_nullable = 'NO' and c.column_default is null and c.is_identity = 'NO' and c.is_generated = 'NEVER')) cols
       from information_schema.columns c where c.table_schema = 'public' group by c.table_name) x;`).trim());
  /* 外部キーの順（参照される表を先に） */
  const fk = psql('restore', `select distinct c.conrelid::regclass::text || '>' || c.confrelid::regclass::text from pg_constraint c
     join pg_namespace n on n.oid = c.connamespace where c.contype = 'f' and n.nspname = 'public' and c.conrelid <> c.confrelid;`)
    .trim().split('\n').filter(Boolean).map((l) => l.split('>').map((x) => x.replace(/^public\./, '').replace(/"/g, '')));
  const names = man.db.map((d) => d.table);
  const order = [], seen = new Set(), visiting = new Set();
  function visit(n) {
    if (seen.has(n) || visiting.has(n)) return;
    visiting.add(n);
    for (const [from, to] of fk) if (from === n && names.includes(to)) visit(to);
    visiting.delete(n); seen.add(n); order.push(n);
  }
  names.slice().sort().forEach(visit);

  for (const name of order) {
    const d = man.db.find((x) => x.table === name);
    const rows = json[name] || [];
    if (d.scope === 'self') { report.skipped.push(name + '（事業者の表。戻し先の B の1行をそのまま使う）'); continue; }
    if (d.scope === 'shared') { report.skipped.push(name + '（事業者の印の無い表。事業者を替えて戻せない）'); continue; }
    const info = colInfo[name] || [];
    const hidden = (d.hidden || []);
    const reqHidden = info.filter((c) => c.required && hidden.includes(c.name)).map((c) => c.name);
    hidden.filter((c) => !reqHidden.includes(c)).forEach((c) => report.emptyCols.push(name + '.' + c));
    if (!rows.length) { report.restored.push(name); continue; }
    const present = new Set();
    rows.forEach((r) => Object.keys(r).forEach((k) => present.add(k)));
    const gen = info.filter((c) => c.generated).map((c) => c.name);
    const cols = info.map((c) => c.name).filter((c) => present.has(c) && !gen.includes(c));
    const unknown = [...present].filter((c) => !info.some((x) => x.name === c));
    if (unknown.length) report.notRestored.push(name + ': 戻し先に無い列 ' + unknown.join('・'));
    const ident = info.some((c) => c.identity && cols.includes(c.name));
    const body = JSON.stringify(rows.map((r) => (Object.prototype.hasOwnProperty.call(r, 'tenant_id') ? Object.assign({}, r, { tenant_id: B }) : r)));
    const id = (c) => '"' + c.replace(/"/g, '""') + '"';
    const cl = cols.map(id).join(', ');
    /* 書き出さない列で、空にできない物（切り替えの作業中の札など）は、行ごとに新しい値を入れる */
    const mk = reqHidden.map((c) => ', ' + id(c)).join(''), mv = reqHidden.map(() => ", 'remade-' || gen_random_uuid()").join('');
    const r = psql('restore', `begin;
alter table public."${name}" disable trigger user;
insert into public."${name}" (${cl}${mk}) ${ident ? 'overriding system value ' : ''}select ${cl}${mv} from jsonb_populate_recordset(null::public."${name}", ${dollar(body)}::jsonb);
set constraints all immediate;
alter table public."${name}" enable trigger user;
commit;`, { allowFail: true });
    if (r.error) report.notRestored.push(name + ': 入れられなかった（SQLSTATE ' + r.error + '）');
    else { report.restored.push(name); reqHidden.forEach((c) => report.remade.push(name + '.' + c)); }
  }

  console.log('\n— 5. 表ごとの件数（目録 = 戻し先の B）—');
  const bcnt = JSON.parse(psql('restore', 'select jsonb_object_agg(x.t, x.n) from (' + names.map((n) => {
    const d = man.db.find((x) => x.table === n);
    const w = d.scope === 'self' ? `id = '${B}'` : (d.scope === 'tenant' ? `tenant_id = '${B}'` : 'true');
    return `select ${q(n)} as t, (select count(*) from public."${n}" where ${w}) as n`;
  }).join(' union all ') + ') x;').trim());
  const bad = man.db.filter((d) => d.scope !== 'shared' && bcnt[d.table] !== d.count);
  bad.forEach((d) => console.log('    不一致 ' + d.table.padEnd(28) + ' 目録 ' + d.count + ' / 戻し先 ' + bcnt[d.table]));
  t('入れられなかった表・列が無い', report.notRestored.length === 0, report.notRestored.join('、'));
  t('表ごとの件数が目録と一致する（' + man.db.length + ' 表）', bad.length === 0, bad.map((d) => d.table).join('、'));
  console.log('    合計: 目録 ' + man.db.reduce((s, d) => s + d.count, 0) + ' 行 / 戻し先 ' + man.db.reduce((s, d) => s + (bcnt[d.table] || 0), 0) + ' 行');

  console.log('\n— 6. 値の突き合わせ（キーの列で行を合わせ、tenant_id・書き出さない列を除いた全列を比べる）—');
  /* 試験の行に、戻しで崩れやすい値が入っていることを先に確かめる（入っていなければ突き合わせが素通りになる） */
  const zj = (n) => JSON.stringify(json[n] || []);
  t('突き合わせる行に jsonb・text[]・改行・引用符・先頭が = の値が入っている',
    /"data":\{/.test(zj('kv_entries')) && /\\n/.test(zj('kv_entries')) && /\\"a\\"/.test(zj('kv_entries')) &&
    (json.master_residents || []).some((r) => Array.isArray(r.target_apps) && r.target_apps.includes('b,c')) &&
    (json.master_residents || []).some((r) => r.name === '=1+1') && (json.allowed_accounts || []).some((r) => /^=/.test(r.label || '')), '');
  const mine = man.db.filter((d) => d.scope === 'tenant');   // tenants（self）は戻し先の B の行そのもの・事業者の印の無い表（shared）は戻さない
  const keysOf = JSON.parse(psql('restore', 'select jsonb_object_agg(x.t, x.k) from (' + mine.map((d) => `select ${q(d.table)} as t, to_jsonb(private.export_keycols(${q(d.table)})) as k`).join(' union all ') + ') x;').trim());
  for (const n of Object.keys(keysOf)) {
    const k = (keysOf[n] || []).filter((c) => c !== 'tenant_id');
    keysOf[n] = k.length ? k : null;   // キーが tenant_id だけの表（事業者ごとに1行）・キーの無い表は全列で合わせる
  }
  const dropOf = (d) => ['tenant_id'].concat(d.hidden || []);
  const readRows = (db, tenant) => JSON.parse(psql(db, 'select jsonb_object_agg(x.t, x.r) from (' + mine.map((d) =>
    `select ${q(d.table)} as t, (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public."${d.table}" t where tenant_id = '${tenant}') as r`).join(' union all ') + ') x;').trim());
  const readB = () => readRows('restore', B);
  function compareAll(rowsB) {
    const valBad = []; let compared = 0;
    for (const d of mine) {
      const r = diffRows(json[d.table] || [], rowsB[d.table], keysOf[d.table], dropOf(d));
      compared += r.compared;
      if (!r.ok) valBad.push(d.table + '（' + r.text + '）');   // 値は出さない。表・列の名前と件数だけ
    }
    return { valBad, compared };
  }
  const rowsB = readB();
  const cmp = compareAll(rowsB);
  t('戻し先 B の行の値が、ZIP の db/<表>.json の行と全列一致する（' + mine.length + ' 表・' + cmp.compared + ' 行・キーの列で突き合わせ）', cmp.valBad.length === 0, cmp.valBad.join('、'));
  /* 元の DB と、戻した DB を直接比べる（ZIP と戻し先だけを比べると、書き出す時に値が欠けても、両方が同じように欠けて見つからない）。
     指紋は DB の中で作る（JS の数の読み方を通さない）。違う時だけ、行を読んで列の名前を出す */
  const marks = (db, tenant) => JSON.parse(psql(db, 'select jsonb_object_agg(x.t, x.h) from (' + mine.map((d) =>
    `select ${q(d.table)} as t, (select md5(coalesce(string_agg(j, ',' order by j collate "C"), '')) from (select (to_jsonb(t) - array[${dropOf(d).map(q).join(',')}]::text[])::text as j from public."${d.table}" t where tenant_id = '${tenant}') y) as h`).join(' union all ') + ') x;').trim());
  const hA = marks('postgres', A), hB = marks('restore', B);
  const lost = mine.map((d) => d.table).filter((n) => hA[n] !== hB[n]);
  const rowsA = lost.length ? readRows('postgres', A) : {};
  t('元の DB の A の行と、戻し先の B の行が、全部の表の全列で同じ（指紋・' + mine.length + ' 表）', mine.length > 0 && lost.length === 0,
    lost.map((n) => n + '（' + (diffRows(rowsA[n], rowsB[n], keysOf[n], dropOf(mine.find((d) => d.table === n))).text || '細かい値の違い') + '）').join('、'));
  /* 突き合わせが空振りしていないことの確かめ (1): 全部の表の全部の列で、値を1つだけ変えて見つけられるか（読んだ行の写しで・DB は変えない） */
  const blind = []; let flips = 0;
  for (const d of mine) {
    const drop = dropOf(d), rows = (rowsB[d.table] || []).slice(0, 50);   // 多い表は先頭の50行だけで見る
    const pick = new Set(rows.map((r) => canon((keysOf[d.table] || Object.keys(r).filter((c) => !drop.includes(c))).map((k) => r[k]))));
    const zs = (json[d.table] || []).filter((r) => pick.has(canon((keysOf[d.table] || Object.keys(r).filter((c) => !drop.includes(c))).map((k) => r[k]))));
    for (const c of (colInfo[d.table] || []).map((x) => x.name).filter((x) => !drop.includes(x))) {
      const at = rows.findIndex((r) => r[c] !== null && r[c] !== undefined);
      if (at < 0) { blind.push(d.table + '.' + c + '（値が無い）'); continue; }
      const broken = rows.slice(); broken[at] = Object.assign({}, rows[at], { [c]: typeof rows[at][c] === 'string' ? rows[at][c] + 'x' : null });
      flips++;
      if (diffRows(zs, broken, keysOf[d.table], drop).ok) blind.push(d.table + '.' + c);
    }
  }
  t('全部の表の全部の列（' + flips + ' か所）で、値を1つだけ変えると見つける', blind.length === 0 && flips > 0, blind.join('、'));
  /* 確かめ (2): 戻し先の DB の1行の1列・配列の1つを、わざと変えて見つけられるか */
  psql('restore', `alter table public.master_residents disable trigger user;
update public.master_residents set kana = kana || 'x', target_apps = array['a'] where tenant_id = '${B}' and source_id = 'X001';
alter table public.master_residents enable trigger user;`);
  const cmp2 = compareAll(readB());
  t('DB の値をわざと変えた時（master_residents の2列）も、表と列の名前で見つける', cmp2.valBad.length === 1 && /^master_residents（値が違う行 1・列 /.test(cmp2.valBad[0]) &&
    /kana/.test(cmp2.valBad[0]) && /target_apps/.test(cmp2.valBad[0]), cmp2.valBad.join('、'));
  t('戻し先の B には A の tenant_id の行が1行も無い（別の DB に戻すため参考）', JSON.parse(psql('restore', 'select coalesce(sum(n), 0) from (' + tenTables.map((n) =>
    `select count(*) n from public."${n}" where tenant_id = '${A}'`).join(' union all ') + ') x;').trim()) === 0, '');

  console.log('\n— 7. 戻した DB を使えるか —');
  /* 番号の続き: 戻した行は元の番号を持つが、番号を出す仕組み（sequence）は初めのまま。合わせないと、次の1行が前の番号とぶつかる */
  const seqs = JSON.parse(psql('restore', `select coalesce(jsonb_agg(jsonb_build_object('t', c.table_name, 'c', c.column_name, 's', pg_get_serial_sequence(format('public.%I', c.table_name), c.column_name))), '[]')
     from information_schema.columns c join information_schema.tables b using (table_schema, table_name)
    where c.table_schema = 'public' and b.table_type = 'BASE TABLE' and pg_get_serial_sequence(format('public.%I', c.table_name), c.column_name) is not null;`).trim()).filter((x) => names.includes(x.t));
  const behind = () => psql('restore', seqs.map((x) => `select ${q(x.t)} from (select max("${x.c}") m from public."${x.t}") a, ${x.s} s where a.m >= s.last_value + (case when s.is_called then 1 else 0 end);`).join('\n')).trim().split('\n').filter(Boolean);
  const before = behind();
  psql('restore', seqs.map((x) => `select setval(${q(x.s)}, (select coalesce(max("${x.c}"), 1) from public."${x.t}"));`).join('\n'));
  t('番号の続きを合わせると、次の番号が戻した行とぶつかる表が無い（合わせる前は ' + before.length + ' 表がぶつかる）', seqs.length > 0 && before.length > 0 && behind().length === 0, behind().join('、'));
  const b2 = JSON.parse(asAdmin('restore', begin));
  const off = (b2.tables || []).filter((x) => x.scope === 'tenant' && x.count !== (b.tables.find((y) => y.name === x.name) || {}).count + (x.name === 'export_runs' ? 1 : 0)).map((x) => x.name);
  t('戻した DB で、同じ管理者がもう一度書き出しを始められ、件数が同じ（増えるのはこの書き出しの記録の1行だけ）', b2.tenant_id === B && b2.tables.length === b.tables.length && off.length === 0, off.join('、'));

  console.log('\n結果:');
  console.log('  DB の版: ' + dbLabel);
  console.log('  戻せた表: ' + report.restored.length + ' 表');
  console.log('  本当に戻す時も要る手順: 番号の続きを合わせる（' + before.length + ' 表）・後回しの外部キーを確かめてからトリガを動かす・下の3行の列を入れ直す');
  console.log('  戻していない表: ' + (report.skipped.length ? report.skipped.join('、') : 'なし'));
  console.log('  入れられなかった表・列: ' + (report.notRestored.length ? report.notRestored.join('、') : 'なし'));
  console.log('  新しい値を入れて戻した列（書き出さない列で、空にできない物）: ' + (report.remade.length ? report.remade.join('、') : 'なし'));
  console.log('  空で戻った列（書き出さない合言葉・鍵の類。空にできる列なので行は戻る）: ' + (report.emptyCols.length ? report.emptyCols.join('、') : 'なし'));
  const vault = Object.keys(colInfo).filter((n) => names.includes(n)).flatMap((n) => colInfo[n].filter((c) => /_secret_id$/.test(c.name)).map((c) => n + '.' + c.name));
  console.log('  中身を入れ直す列（金庫の行の番号だけが戻る。合言葉そのものは書き出しに無い）: ' + (vault.length ? vault.join('、') : 'なし'));
  if (shared.length) console.log('  事業者の印の無い表（書き出しに入った・戻さない）: ' + shared.join('、'));
} catch (e) {
  t('例外なし', false, String(e && e.message || e));
} finally {
  cleanup();
  t('使い捨ての DB を止めて消した', !fs.existsSync(WORK), WORK);
}
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格' + (dbLabel ? '（' + dbLabel + '）' : ''));
process.exit(fail ? 1 : 0);
