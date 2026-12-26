/* check/import_e2e.mjs — 全データの書き出しを、手元の使い捨ての試験用 DB に「戻す」試験（2026-10-26 新設・本人指示／代表者の決定）
 *
 *   node check/import_e2e.mjs [--backend <care-backend のパス>] [--carelog <care-log のパス>] [--upto 0024]
 *   （既定は ../care-backend・移行は全部。care-log は ../care-log か ../th-su/care-log があれば使う。無いと、本番にある列を確かめられないので不合格にする）
 *   --upto は、その番号までの移行だけを流す（0025 の前の古い export_begin() でも回ることを確かめる時）
 *   --seed は、架空の行の乱数の種を変える（部品を直した時に、たまたま通っているだけでないかを確かめる時）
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
 *      （続きを読む所は、全部の表を1行ずつ読み直して同じ行になるかも確かめる）→ 画面と同じ組み立て（accounts-export.js の _buildFiles・su-export.js の zip を vm で読む）で ZIP →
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
 *   6. 戻した先の DB を使えるかを確かめる: 番号の続きを合わせる・切り替えの印の写しを作り直す →
 *      引数の無い読むだけの口を全部呼び、元と同じ答えになる（管理者と、ログインしていない人）→ 同じ管理者がもう一度書き出しを始められ、件数が同じ
 *   7. 書き出しに入らない表・箱（スキーマ）・列は、理由つきの一覧（OUT_TABLES・DICT_TABLES・OUT_SCHEMAS・OUT_COLS）にある物だけ。無い物が増えたら落ちて知らせる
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
import { createHash } from 'node:crypto';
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

/* 1回で返す量の上限（0083・約 2MB）で分けて読む所を通す行（1行 約 72 万バイト × 5 と、1行だけで上限を超える 約 250 万バイト × 1） */
const SEED_BIG = `insert into public.kv_history (tenant_id, key, rev, data)
  select '${A}', 'care_schedule_v2', i, jsonb_build_object('n', i, '長い文', repeat('架空', case when i = 3 then 420000 else 120000 end)) from generate_series(1, 6) i;`;
/* 専用の関数で中の形まで確かめる列の見本（表の形だけからは作れない物だけを書く） */
const HINTS = {
  'geno_fam_proposals.items': [[{ before: { name: '架空 花子', relation: '長女' },
    after: { name: '架空 花子', relation: '長女', phone: '000-0000-0000', kp: true, contactOrder: '1', contactTime: '夜', contactMethod: '電話' } }],
    /* 前の版（連絡の順番などが無かった頃）の形 */
    [{ before: { name: '架空 花子', relation: '長女' }, after: { name: '架空 花子', relation: '長女', phone: '000-0000-0000', kp: true } }]]
};
/* 書き出しに入らない物と理由。ここに無い表・箱・列が増えたら、この試験が落ちて知らせる（書き出しに入れるか、理由を書いて足すかを決める） */
const OUT_TABLES = [[/^payroll_/, '給与（書き出しに入れない決まり・控えは毎晩別に取る）']];
/* 移行が中身を入れる辞書（書き出さなくても、移行を流せば同じ中身が入る。画面から書き換える表は、ここに足さない） */
const DICT_TABLES = ['res_field_cat'];
/* 書き出さない列（名前に合言葉・鍵の語を含む文字の列は、データベースが自動で外す）。
   業務の値を入れる列が、名前のせいでここに入ると、書き出しから黙って消える */
const OUT_COLS = [
  [/^[a-z]+_op\.token$/, '切り替えの作業中の札（作業のたびに作り直す）'],
  [/^shift_leases\.token$/, 'シフト作成の「編集中」の札（開くたびに作り直す）']
];
/* 箱は丸ごと。private だけは、いろいろな物が1つずつ足される箱なので、中の表の名前の印（tag）まで決める。
   印にしてあるのは、公開の場所に中の表の名前を並べないため。増えた時は、名前と印がこの試験の結果に出る */
const tag = (s) => createHash('sha256').update(s).digest('hex').slice(0, 8);
const OUT_SCHEMAS = {
  private: { why: '設定・合言葉の類（本人が決めた打刻のパスコードを含む）・回数の控えと、端末の登録・2段階認証を外した記録・取り消しや完全に消した体重の印・勤怠の記録されていない打刻の控え（控えは毎晩別に取る）',
    tables: '9b7b3844 743eb287 5cf8afca 393df005 1fa3b91b ef3975c2 158b5890 3ef8eb49 f57d52cd 3b771c10 c70af558 5866644e 8b8b9ee5 5c1c055d d56aca21 805e25a9 2e31aa7b dd97beca 2f06afcf c61d2ce0 18f0839b'.split(' ') },   // 終わりの2つ: 本人が決めた打刻のパスコード・勤怠の記録されていない打刻の控え（代表者の決定 2026-12-26）
  mode_mark: { why: '切り替えの印の写し（印の表から作り直せる。戻した後に作り直して、答えが元と同じかを 7 で確かめる）' },
  kitchen: { why: '厨房アプリ（控えは毎晩別に取る）' }, kitchen_private: { why: '厨房アプリ（控えは毎晩別に取る）' },
  voice: { why: '話して残すの録音と下書き（決めた日数で消す・控えに残さない決まり）' }
};
/* Supabase が持つ箱。ログイン・ファイル置き場・金庫・定時の仕事の中身は、書き出しに入らない（説明書きに書いてある）。
   当社の移行がこの中に表を足していないことだけを確かめる */
const PLATFORM = ['auth', 'cron', 'realtime', 'vault', 'storage', 'extensions'];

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
const report = { restored: [], notRestored: [], remade: [], skipped: [], emptyCols: [], steps: [], todo: [] };

/* CSV を行と欄に分ける（引用符の中の改行・カンマ・2つ重ねの引用符を読む） */
function readCsv(text) {
  const rows = [[]]; let cell = '', inQ = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) { if (ch !== '"') cell += ch; else if (s[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
    else if (ch === '"') inQ = true;
    else if (ch === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (ch === '\r' && s[i + 1] === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); i++; }
    else cell += ch;
  }
  rows.pop();   // 終わりの改行の後の空の行
  return rows;
}
try {
  console.log('土台: 素の PostgreSQL（' + BIN + '）＋ Supabase の真似（00_supabase_stub.sql）');
  console.log('care-backend: ' + backend + '（移行 ' + MIGS.length + ' 本・最後は ' + lastMig + '）');
  /* 手元の写しがいつの物か。care-backend が古いと、本番の形の控えも一緒に古いので、古いことは下の 0 では落ちない */
  for (const [n, dir] of [['care-backend', backend], ['care-log', carelogDir]]) {
    const git = (...a) => { const o = dir ? spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: { ...process.env, TZ: 'Asia/Tokyo' } }) : { status: 1 }; return o.status === 0 ? o.stdout.trim() : ''; };
    const at = git('log', '-1', '--format=%cd', '--date=format-local:%Y-%m-%d %H:%M'), behind = git('rev-list', '--count', 'HEAD..origin/main');
    console.log('  ' + n + ' の写し: ' + (!dir ? 'ありません' : !at ? 'コミットの日時が分かりません' : 'いちばん新しいコミットは ' + at + '（日本時間）'
      + (behind === '' ? '・main と比べられません（新しいかは上の日時で見る）' : Number(behind) ? ' ★main より ' + behind + ' 件古い写しです。最新にしてから回してください' : '・最後に取り直した時の main と同じか新しい')));
  }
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
  /* Supabase が持つ箱の表のうち、真似の SQL が作った物（残りは当社の移行が足した物） */
  const platTables = () => psql('postgres', `select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname in (${PLATFORM.map(q).join(', ')}) order by 1;`).trim().split('\n').filter(Boolean);
  const platKnown = new Set();
  const byStub = (fn) => { const b = new Set(platTables()); fn(); platTables().forEach((x) => b.has(x) || platKnown.add(x)); };
  /* 本番の形の控え（schema-pin.json）と、手元の形。終わりの30本の移行は、流す前の「列の形」も控える（まだ本番に流していない分の違いを見分けるため）。
     列の形の指紋の作り方は、schema-pin.mjs の文から取り出して使う（取り出せない形に変わったら、下の 0 で落ちて知らせる） */
  const pinFile = path.join(SB, 'checks', 'schema-pin.json'), pinTool = path.join(backend, 'tools', 'schema-pin.mjs');
  const pinSql = !UPTO && fs.existsSync(pinFile) && fs.existsSync(pinTool) ? (await import(pathToFileURL(pinTool).href)).prodSql() : '';
  const shape = () => JSON.parse(psql('postgres', "set search_path = '';\n" + pinSql).trim()).objs;
  const colExpr = (/'col', (\(select md5\([\s\S]*?\)),\s*'trg',/.exec(pinSql) || [])[1] || '';
  const COLS = "set search_path = '';\nselect jsonb_object_agg('public.' || c.relname, " + colExpr + ") from pg_catalog.pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r';";
  const colsNow = () => (!colExpr ? {} : JSON.parse(psql('postgres', COLS).trim() || '{}') || {});
  const colsBefore = [];
  const runAll = (files, tf) => files.forEach((f, i) => { if (pinSql && i >= files.length - 30) colsBefore.push(colsNow()); psqlFile('postgres', f, tf); });
  byStub(() => psqlFile('postgres', path.join(SB, 'tests', '00_supabase_stub.sql')));
  if (!has('vault.secrets')) byStub(() => stub('vault_stub.sql'));
  for (const f of CARELOG) psqlFile('postgres', f);
  runAll(MIGS.map((f) => path.join(SB, 'migrations', f)));
  if (LATE.length) {
    byStub(() => stub('cron_stub.sql'));
    if (!has('realtime.messages')) byStub(() => stub('realtime_stub.sql'));
    for (const f of LATE) psqlFile('postgres', f, noCron);
    stub('carelog_member_only_initplan.sql'); stub('carelog_role_checks_initplan.sql');
    runAll(AFTER, noCron);
  }
  psql('template1', 'create database restore template postgres;');
  const nargs = psql('postgres', "select string_agg(pronargs::text, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'export_begin';").trim();
  const v25 = nargs === '2';
  dbLabel = v25 ? '0025（export_begin(p_encrypted, p_plain_reason)）で回した' : (nargs === '0' ? '0024 まで（古い export_begin()）で回した' : '');
  if (!dbLabel) throw new Error('export_begin の形が分かりません（引数の数 ' + nargs + '）');
  console.log('DB の版: ' + dbLabel + '（移行の最後 ' + lastMig + '）');

  if (!UPTO) {
    console.log('\n— 0. 手元の表が本番と同じか（care-backend の本番の形の控え）—');
    if (!pinSql) t('本番の形の控え（schema-pin.json）がある', false, 'care-backend を最新にしてください');
    else {
      const pin = JSON.parse(fs.readFileSync(pinFile, 'utf8')).objs;
      const here = shape();
      const tbl = (o) => Object.keys(o).filter((k) => o[k] && o[k].k === 'r' && /^public\./.test(k));
      const lack = tbl(pin).filter((k) => !here[k]), cols = tbl(pin).filter((k) => here[k] && here[k].col !== pin[k].col), more = tbl(here).filter((k) => !pin[k]);
      t('本番の public の表 ' + tbl(pin).length + ' が、手元に全部ある', tbl(pin).length > 0 && lack.length === 0, lack.join('、'));
      /* 終わりの30本の移行のどれかを流す前の形が本番と同じなら、まだ本番に流していない分。どの形とも違えば、手元に無い移行がある（＝その列を確かめていない） */
      const own = colsNow();
      t('列の形の指紋の作り方が、本番の形の控えと同じ（違う時は、schema-pin.mjs の文の形が変わった。取り出し方 colExpr を直す）', tbl(here).every((k) => own[k] === here[k].col), '');
      const ahead = cols.filter((k) => colsBefore.some((o) => o[k] === pin[k].col)), odd = cols.filter((k) => !ahead.includes(k));
      t('本番の表の列が、手元に全部ある（列の名前・型・必須・初めの値）', odd.length === 0,
        odd.join('、') + '（手元に無い移行があるか、まだ本番に流していない移行が30本より多くたまっている。' + (AFTER.length || !LATE.length ? 'care-backend・care-log を最新にしてください' : 'ケアログの写しが無いため。care-log を取り出し、--carelog で渡してください') + '）');
      console.log('    まだ本番に流していない移行で列が変わる表: ' + (ahead.length ? ahead.join('、') : 'なし'));
      console.log('    手元にだけある表（まだ本番に流していない移行の分）: ' + (more.length ? more.join('、') : 'なし'));
    }
  }

  console.log('\n— 1. 架空の事業者 A に、書き出しに入る全部の表へ行を入れる —');
  psql('postgres', SEED);
  const tenTables = psql('postgres', TEN_TABLES_SQL).trim().split('\n').filter(Boolean);
  const cap2mb = MIGS.some((f) => f.slice(0, 4) === '0083');
  const seeded = seedAll({ sql: (s) => psql('postgres', s), dollar, tenants: [A, C], only: tenTables, hints: HINTS, seed: Number(args.seed) || undefined });
  if (cap2mb) psql('postgres', SEED_BIG);
  /* 切り替えの印の写し（mode_mark）のある版では、A を「切り替えた後」にしておく（切り替える前のままだと、戻し忘れても答えが同じになる） */
  const markKinds = has('mode_mark.flag') ? psql('postgres', 'select distinct kind from mode_mark.flag order by 1;').trim().split('\n').filter(Boolean) : [];
  const MARKS = "select private.mode_mark_sync(k) from (select distinct kind as k from mode_mark.flag) x;";
  if (markKinds.length) psql('postgres', markKinds.map((k) => `update public."${k}_mode" set mode = 'live' where tenant_id = '${A}';`).join('\n') + '\n' + MARKS);
  t('書き出しに入る ' + tenTables.length + ' 表すべてに、架空の行を作って入れた（A と、ほかの事業者 C）', seeded.tables === tenTables.length && seeded.failed.length === 0, seeded.failed.join('、'));
  t('作った行を、重なり以外の理由で捨てていない（重なりで入らなかった行 ' + seeded.dup + '）', seeded.dropped.length === 0, seeded.dropped.join('、'));
  t('値を作れない列が無い（新しい書き方の決まりが増えたら import-seed.mjs の候補を足す）', seeded.noValue.length === 0, seeded.noValue.join('、'));
  t('どの行でも空のままの列が無い（' + seeded.cols + ' 列すべてで値の戻りを確かめられる）', seeded.blank.length === 0, seeded.blank.join('、'));
  console.log('    空の値の戻りも確かめる列: ' + (seeded.nullable - seeded.neverNull.length) + ' / 空にできる列 ' + seeded.nullable + '（残りは、ほとんどが事業者ごとに1行だけの表の列。値がある時の戻りだけを確かめる）');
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
  /* 架空の行は1表に数行なので、続きを読む所は 2000 行ずつでは通らない。全部の表を、約50回に分けて（数行の表は1行ずつ）読み直して比べる */
  const steps = JSON.parse(asAdmin('postgres', `create temp table pg_same (t text, calls int, same boolean);
do $x$
declare b jsonb := ${dollar(JSON.stringify(b.tables.map((x) => ({ n: x.name, l: Math.max(1, Math.ceil(x.count / 50)) }))))}; o jsonb; r jsonb; a jsonb; acc jsonb; f jsonb; n int;
begin
  for o in select x from jsonb_array_elements(b) x loop
    acc := '[]'; a := null; n := 0;
    loop
      r := public.export_page(${Number(b.run_id)}, o ->> 'n', a, (o ->> 'l')::int);
      acc := acc || (r -> 'rows'); a := nullif(r -> 'next', 'null'::jsonb); n := n + 1;
      exit when a is null or n > 200;
    end loop;
    f := '[]'; a := null;
    loop
      r := public.export_page(${Number(b.run_id)}, o ->> 'n', a, 2000);
      f := f || (r -> 'rows'); a := nullif(r -> 'next', 'null'::jsonb);
      exit when a is null;
    end loop;
    insert into pg_same values (o ->> 'n', n, acc = f and n >= jsonb_array_length(f) / (o ->> 'l')::int);
  end loop;
end $x$;
select jsonb_build_object('n', count(*), 'calls', sum(calls), 'ng', coalesce(jsonb_agg(t) filter (where not same), '[]')) from pg_same;`));
  t('全部の表を、1行ずつ（多い表は約50回に分けて）読んでも同じ行になる（' + steps.n + ' 表・' + steps.calls + ' 回）', steps.n === b.tables.length && steps.ng.length === 0, steps.ng.join('、'));
  const shared = b.tables.filter((x) => x.scope === 'shared').map((x) => x.name);
  t('表ごとの件数: export_page で受け取った数 = export_begin が数えた数', b.tables.every((x) => data[x.name].length === x.count),
    b.tables.filter((x) => data[x.name].length !== x.count).map((x) => x.name));
  const wrong = b.tables.filter((x) => x.scope === 'tenant' && (!data[x.name].length || data[x.name].some((r) => r.tenant_id !== A))).map((x) => x.name);
  t('書き出した行は全部 A の行で、ほかの事業者 C の行が混ざらない（' + tenTables.length + ' 表）', wrong.length === 0 && tenTables.every((n) => data[n]), wrong.join('、'));

  console.log('\n— 2b. 書き出しに入らない列・表・箱 —');
  /* 隠した列が決めた物だけか・決めた列が隠れているか（逆に出ていないか）の両方を見る。目録の hidden だけを信じると、業務の列が隠れても気づけない */
  const outCol = (c) => OUT_COLS.find(([re]) => re.test(c));
  const hiddenCols = b.tables.flatMap((x) => (x.hidden || []).map((c) => x.name + '.' + c));
  const shownCols = b.tables.flatMap((x) => [...new Set(data[x.name].flatMap((r) => Object.keys(r)))].map((c) => x.name + '.' + c));
  const allCols = JSON.parse(psql('restore', "select jsonb_agg(table_name || '.' || column_name) from information_schema.columns where table_schema = 'public';").trim()).filter((c) => b.tables.some((x) => x.name === c.split('.')[0]));
  t('書き出さない列は、理由の分かっている物だけ（' + hiddenCols.length + ' 列）', hiddenCols.every(outCol), hiddenCols.filter((c) => !outCol(c)).join('、') + '（名前に合言葉・鍵の語を含むため外れた。業務の値なら、列の名前を変えてください）');
  t('書き出さないと決めた列（札）が、書き出しに出ていない', !shownCols.some(outCol), shownCols.filter(outCol).join('、'));
  const lackCols = allCols.filter((c) => !hiddenCols.includes(c) && !shownCols.includes(c));
  t('ほかの列は、全部の表で書き出しに入っている（' + (allCols.length - hiddenCols.length) + ' 列）', lackCols.length === 0 && allCols.length > hiddenCols.length, lackCols.join('、'));
  const listCols = b.tables.filter((x) => (x.columns || []).map((c) => c.name).slice().sort().join() !== allCols.filter((c) => c.split('.')[0] === x.name && !hiddenCols.includes(c)).map((c) => c.split('.')[1]).sort().join()).map((x) => x.name);
  t('目録の列の一覧も、書き出した列と同じ', listCols.length === 0, listCols.join('、'));
  if (!UPTO) {
    const inside = new Set(b.tables.map((x) => x.name));
    const rest = psql('restore', `select t.table_name || '|' || exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t.table_name and c.column_name = 'tenant_id')
      from information_schema.tables t where t.table_schema = 'public' and t.table_type = 'BASE TABLE' order by 1;`).trim().split('\n').map((l) => l.split('|')).filter(([n]) => !inside.has(n));
    const unknown = [];
    for (const [n, ten] of rest) {
      const why = OUT_TABLES.find(([re]) => re.test(n));
      /* 辞書は、名前を決めた物だけ（移行が初めの1行を入れる設定の表を、辞書と取り違えないため）。戻し先にも移行で中身が入っていること */
      const dict = !why && DICT_TABLES.includes(n) && ten === 'false' && psql('restore', `select exists (select 1 from public."${n}");`).trim() === 't';
      if (!why && !dict) unknown.push(n);
      else if (dict) console.log('    ' + n + ' … 移行が入れる辞書（書き出さなくても、移行を流せば入る）');
    }
    for (const [re, why] of OUT_TABLES) console.log('    ' + rest.filter(([n]) => re.test(n)).length + ' 表（' + String(re) + '）… ' + why);
    t('書き出しに入らない public の表は、理由の分かっている物だけ', unknown.length === 0, unknown.join('、'));
    const sch = JSON.parse(psql('restore', `select coalesce(jsonb_agg(x order by x ->> 'n'), '[]') from (select jsonb_build_object('n', n.nspname, 't', jsonb_agg(c.relname order by c.relname)) x
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and n.nspname !~ '^pg_'
       and n.nspname not in ('public', 'information_schema', ${PLATFORM.map(q).join(', ')}) group by n.nspname) y;`).trim());
    sch.forEach((s) => console.log('    箱 ' + s.n + '（' + s.t.length + ' 表）… ' + (OUT_SCHEMAS[s.n] ? OUT_SCHEMAS[s.n].why : '理由の書いていない箱')));
    const oddBox = sch.flatMap((s) => (!OUT_SCHEMAS[s.n] ? [s.n] : !OUT_SCHEMAS[s.n].tables ? [] : s.t.filter((x) => !OUT_SCHEMAS[s.n].tables.includes(tag(x))).map((x) => s.n + '.' + x + '（印 ' + tag(x) + '）')));
    t('書き出しに入らない箱（スキーマ）と、その中の表は、理由の分かっている物だけ', oddBox.length === 0, oddBox.join('、'));
    const oddPlat = platTables().filter((x) => !platKnown.has(x));
    t('Supabase が持つ箱（' + PLATFORM.join('・') + '）に、当社の移行が表を足していない', oddPlat.length === 0, oddPlat.join('、'));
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

  /* CSV は表計算で見るための物で、戻すのには使わない。行の数・列の名前・空でない値が空になっていないことだけを見る */
  const csvBad = man.db.filter((d) => {
    const f = z['db/' + d.table + '.csv'];
    if (!f) return true;
    const [head, ...body] = readCsv(new TextDecoder().decode(f)), rows = json[d.table], cols = d.columns || [];
    return !head || head.join() !== cols.join() || body.length !== rows.length || rows.some((r, i) => body[i].length !== cols.length || cols.some((c, k) => (body[i][k] === '') !== (r[c] === null || r[c] === undefined || r[c] === '')));
  }).map((d) => d.table);
  t('CSV も、行の数・列の名前・値の有る無しが JSON と同じ（' + man.db.length + ' 表）', csvBad.length === 0, csvBad.join('、'));

  console.log('\n— 4. 空の事業者 B（別の DB）へ戻す —');
  psql('restore', `insert into public.tenants (id, name) values ('${B}', '試験用 戻し先の事業者');`);
  /* 列の情報（戻し先の DB）: identity・生成列・NOT NULL で既定値なし */
  const colInfo = JSON.parse(psql('restore', `select coalesce(jsonb_object_agg(table_name, cols), '{}') from (
     select c.table_name, jsonb_agg(jsonb_build_object('name', c.column_name, 'identity', c.is_identity = 'YES', 'generated', c.is_generated = 'ALWAYS', 'empty', c.is_nullable = 'YES',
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
    /* 多い表は、先頭の50行と、列ごとに値の入っている初めの1行だけで見る */
    const drop = dropOf(d), all = rowsB[d.table] || [];
    const rows = all.length <= 50 ? all : [...new Set(all.slice(0, 50).concat((colInfo[d.table] || []).map((c) => all.find((r) => r[c.name] != null)).filter(Boolean)))];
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
  report.steps.push('番号の続き（sequence）を、戻した行の最大に合わせる（合わせる前は ' + before.length + ' 表で、次の1行が前の番号とぶつかる）');
  /* 切り替えの印の写しは、印の表のトリガが作る別の箱にあり、書き出しに入らない。トリガを止めて戻すので、作り直さないと「まだ切り替え前」と答える */
  /* 引数の無い読むだけの口を全部呼び、元と戻し先の答えを比べる。
     書き出しに入らない表・箱は、元も戻し先も移行が入れた行だけなので、ここでは違いが出ない。そこを読む口は、下で名前を出す */
  const asks = JSON.parse(psql('restore', `select coalesce(jsonb_agg(jsonb_build_object('f', p.proname, 'anon', has_function_privilege('anon', p.oid, 'execute')) order by p.proname), '[]')
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.provolatile in ('s', 'i') and p.pronargs = p.pronargdefaults
      and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype) and has_function_privilege('authenticated', p.oid, 'execute');`).trim());
  const answers = (db, who, list) => {
    const claims = who === 'anon' ? '{"role":"anon"}' : CLAIMS;
    const out = psql(db, `select set_config('request.jwt.claims', ${q(claims)}, false);
create temp table ans (f text, a text);
grant insert, select on ans to anon, authenticated;
set role ${who === 'anon' ? 'anon' : 'authenticated'};
do $x$ declare f text; v text; begin
  foreach f in array array[${list.map((x) => q(x.f)).join(',')}]::text[] loop
    begin execute format('select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), ''[]'')::text from public.%I() x', f) into v; exception when others then v := '断られた ' || sqlstate; end;
    insert into ans values (f, v);
  end loop;
end $x$;
select jsonb_object_agg(f, a) from ans;`).trim().split('\n').pop();
    return JSON.parse(out || '{}');
  };
  const anonAsks = asks.filter((x) => x.anon);
  const readAll = (db) => ({ anon: anonAsks.length ? answers(db, 'anon', anonAsks) : {}, admin: asks.length ? answers(db, 'admin', asks) : {} });
  const ansA = readAll('postgres'), ansA2 = readAll('postgres');
  /* 今の時刻を返す口は、同じ DB に2回聞いても答えが違う。その動いた項目（now・time など）だけを外して比べる（ほかの時刻の違いは隠さない）。
     並びは、並べ替えの値が同じ行だと入れた順で変わるので、中身の文字で並べ直してから比べる */
  const readJ = (v) => { try { return JSON.parse(String(v).split(A).join('<事業者>').split(B).join('<事業者>')); } catch (e) { return String(v); } };
  const isObj = (v) => v !== null && typeof v === 'object';
  const moved = (a, a2, at = '') => (isObj(a) && isObj(a2) ? [...new Set([...Object.keys(a), ...Object.keys(a2)])].flatMap((k) => moved(a[k], a2[k], at + '/' + (Array.isArray(a) ? '*' : k))) : a === a2 ? [] : [at]);
  /*   （並びだけが動いた口では、何も外さない。時刻が1行だけ動いた口では、ほかの行の同じ項目も外れる＝今はそういう口は無い） */
  const plainOf = (v, skip, at = '') => {
    if (skip.includes(at)) return '"<動く値>"';
    if (Array.isArray(v)) return '[' + v.map((x) => plainOf(x, skip, at + '/*')).sort().join() + ']';
    return isObj(v) ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + plainOf(v[k], skip, at + '/' + k)).join() + '}' : JSON.stringify(v === undefined ? null : v);
  };
  const diffAns = (x, y) => ['anon', 'admin'].flatMap((w) => Object.keys(x[w]).filter((f) => { const a1 = readJ(ansA[w][f]), a2 = readJ(ansA2[w][f]), m = plainOf(a1, []) === plainOf(a2, []) ? [] : moved(a1, a2); return plainOf(readJ(x[w][f]), m) !== plainOf(readJ(y[w][f]), m); })
    .map((f) => f + (w === 'anon' ? '（ログインしていない人）' : '')));
  if (markKinds.length) {
    const stale = diffAns(ansA, readAll('restore'));
    t('切り替えの印は、行を戻しただけでは元と違う答えになる（この確かめが空振りしていない）', stale.length > 0, '');
    psql('restore', MARKS);
    const still = diffAns(ansA, readAll('restore'));
    report.steps.push('切り替えの印の写しを作り直す（作り直す前は、' + stale.filter((f) => !still.includes(f)).join('・') + ' が「切り替え前」と答える）: ' + MARKS);
  }
  const ansBad = diffAns(ansA, readAll('restore'));
  const answered = Object.values(ansA.admin).filter((v) => !/^断られた/.test(v)).length;
  t('引数の無い読むだけの口の答えが、元と戻し先で同じ（' + asks.length + ' 個・うち答えが返る物 ' + answered + '・ログインしていない人 ' + anonAsks.length + '）', ansBad.length === 0 && answered > 0, ansBad.join('、'));
  /* 書き出しに入らない表・箱を読む関数（呼び先も含む）を本文からたどり、そこを戻すまで答えが変わりうる口の名前を出す（本文から分かる分だけ。その場で組み立てる SQL は分からない）。
     ログインの役割を調べる関数（private.my_…）は端末の登録も見る。ほとんど全部の口が呼ぶので、たどらずに、手順の文に書く */
  const pv = JSON.parse(psql('restore', `set search_path = '';
select jsonb_build_object(
    't', (select coalesce(jsonb_agg(n.nspname || '.' || c.relname), '[]') from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p')),
    'f', (select jsonb_agg(jsonb_build_object('n', n.nspname || '.' || p.proname, 's', case when p.prosrc = '' then pg_get_functiondef(p.oid) else p.prosrc end))
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prokind in ('f', 'p') and n.nspname in ('public', 'private', 'voice', 'kitchen', 'kitchen_private')));`).trim());
  const refs = (s) => [...s.matchAll(/\b[a-z_]+\.[a-z_0-9]+/g)].map((m) => m[0]);
  const readers = (isOut, head = '戻すまで答えが元と違いうる') => {
    const hit = new Set(pv.t.filter(isOut));
    for (let n = -1; n !== hit.size;) { n = hit.size; pv.f.forEach((f) => { if (!hit.has(f.n) && !/^private\.my_/.test(f.n) && refs(f.s).some((r) => hit.has(r))) hit.add(f.n); }); }
    const l = asks.map((x) => x.f).filter((f) => hit.has('public.' + f));
    return l.length ? '。' + head + '、引数の無い口: ' + l.join('・') : '';
  };
  const pay = (n) => /^public\./.test(n) && OUT_TABLES.some(([re]) => re.test(n.slice(7)));
  for (const [isOut, what, head] of [
    [(n) => /^private\./.test(n), '設定の箱（private）: 毎晩の控えから戻す。控えが無ければ、設定（機能のスイッチなど）を入れ直す。端末の登録はログインの番号に結び付いているので、ログインの表（auth・控えに入らない）も新しくなった時は、控えから戻しても使えない＝QR で登録した現場の端末を全部登録し直し、ほかの人はログインし直す（管理者は2段階認証も登録し直す・パスワードの人はアカウントを作り直す）'],
    [pay, '給与: 給与の毎晩の控えから戻す（暗証番号は控えに無いので、決め直す）'],
    [(n) => /^kitchen(_private)?\./.test(n), '厨房: 厨房の毎晩の控えから戻す'],
    [(n) => /^voice\./.test(n), '話して残す: 控えに残さない決まりなので、録音と下書きは戻らない', '答えが元と違ったままになる']
  ]) if (pv.t.some(isOut)) report.todo.push(what + readers(isOut, head));   // その箱がまだ無い版（--upto）では出さない
  report.todo.push('添付書類のファイル（置き場 Storage）: 書き出しには台帳の行だけが入り、ファイルは入らない。ファイルの控えから戻す（控えに入っている置き場は care-backend の「毎晩のバックアップ」の手順書で確かめる）');
  const b2 = JSON.parse(asAdmin('restore', begin));
  const off = (b2.tables || []).filter((x) => x.scope === 'tenant' && x.count !== (b.tables.find((y) => y.name === x.name) || {}).count + (x.name === 'export_runs' ? 1 : 0)).map((x) => x.name);
  t('戻した DB で、同じ管理者がもう一度書き出しを始められ、件数が同じ（増えるのはこの書き出しの記録の1行だけ）', b2.tenant_id === B && b2.tables.length === b.tables.length && off.length === 0, off.join('、'));

  console.log('\n結果:');
  console.log('  DB の版: ' + dbLabel);
  console.log('  戻せた表: ' + report.restored.length + ' 表');
  const list = (a) => a.forEach((x, k) => console.log('    ' + (k + 1) + '. ' + x));
  console.log('  本当に戻す時も要る手順（この試験の中でした事）:');
  list(['表の利用者のトリガを止めて行を入れ、後回しの外部キーを確かめてから（set constraints all immediate）動かし直す'].concat(report.steps));
  console.log('  書き出しに無いので、別に戻す物（この試験ではしていない）:');
  list(report.todo.concat(['下の「新しい値」「空」「中身を入れ直す」の列を入れ直す']));
  console.log('  戻していない表: ' + (report.skipped.length ? report.skipped.join('、') : 'なし'));
  console.log('  入れられなかった表・列: ' + (report.notRestored.length ? report.notRestored.join('、') : 'なし'));
  console.log('  新しい値を入れて戻した列（書き出さない列で、空にできない物）: ' + (report.remade.length ? report.remade.join('、') : 'なし'));
  console.log('  空で戻った列（書き出さない合言葉・鍵の類。空にできる列なので行は戻る）: ' + (report.emptyCols.length ? report.emptyCols.join('、') : 'なし'));
  const vault = Object.keys(colInfo).filter((n) => names.includes(n)).flatMap((n) => colInfo[n].filter((c) => /_secret_id$/.test(c.name)).map((c) => n + '.' + c.name));
  console.log('  中身を入れ直す列（金庫の行の番号だけが戻る。合言葉そのものは書き出しに無い）: ' + (vault.length ? vault.join('、') : 'なし'));
  const plain = JSON.parse(psql('restore', "select coalesce(jsonb_agg(table_name || '.' || column_name order by table_name), '[]') from information_schema.columns where table_schema = 'public' and data_type = 'json';").trim());
  console.log('  元と少し違う形で戻る物（意味は同じ）: 中身の項目の並び' + (plain.length ? '（文字のまま置いてある列 ' + plain.join('、') + '）' : '') + '・JSON の null だけが入った欄は空になる');
  const loose = order.filter((n) => (colInfo[n] || []).some((c) => c.name === 'tenant_id' && c.empty));
  console.log('  書き出しに入らない行: 事業者の印（tenant_id）が空の行（印を空にできる表 ' + (loose.length ? loose.join('、') : 'なし') + '）');
  if (shared.length) console.log('  事業者の印の無い表（書き出しに入った・戻さない）: ' + shared.join('、'));
} catch (e) {
  t('例外なし', false, String(e && e.message || e));
} finally {
  cleanup();
  t('使い捨ての DB を止めて消した', !fs.existsSync(WORK), WORK);
}
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格' + (dbLabel ? '（' + dbLabel + '）' : ''));
process.exit(fail ? 1 : 0);
