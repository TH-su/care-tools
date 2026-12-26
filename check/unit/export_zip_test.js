/* 全データの書き出し（su-export.js・accounts-export.js）の試験（2026-10-26 新設）
   実行: node check/unit/export_zip_test.js
   守ること:
     ①作った ZIP を、ほかの道具（Python の zipfile・unzip）がそのまま開ける（壊れていない・名前が化けない）
     ②架空の事業者の書き出しを ZIP にして読み戻すと、JSON は元のデータと1文字も違わない（件数・目録・説明書きも合う）
     ③CSV: BOM・CRLF・引用符と改行の包み方・先頭が = + - @ の値に ' を付ける（表計算ソフトで式にしない）
     ④ZIP の名前は英数字と / . _ - だけ（よその階層へ展開させない）・同じ名前を2つ入れない
     ⑤GAS の読み方: su-data-gas.js の post と同じ形（text/plain・redirect follow・合言葉は本文だけ・URL に載せない）・
       接続設定が無い系統は読まない・断られた系統は「入っていない」にして、断りの文を記録に写さない
   データはすべて架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SRC_X = fs.readFileSync(path.join(ROOT, 'su-export.js'), 'utf8');
const SRC_A = fs.readFileSync(path.join(ROOT, 'accounts-export.js'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
  return !!ok;
}

function box(extra) {
  const b = Object.assign({ TextEncoder, TextDecoder, Uint8Array, Uint32Array, DataView, ArrayBuffer, JSON, Object, Array, Math, Date, Promise,
                            setTimeout, clearTimeout, console }, extra || {});
  b.window = b; b.globalThis = b;
  vm.createContext(b);
  vm.runInContext(SRC_X, b);
  vm.runInContext(SRC_A, b);
  return b;
}

/* ZIP を自前で読む（中央ディレクトリから）。stored だけ */
function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  const n = dv.getUint16(e + 10, true), cdOff = dv.getUint32(e + 16, true);
  const out = {}; let p = cdOff;
  for (let i = 0; i < n; i++) {
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.slice(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(lo + 26, true), lel = dv.getUint16(lo + 28, true);
    out[name] = { flags, method, data: buf.slice(lo + 30 + lnl + lel, lo + 30 + lnl + lel + size) };
    p += 46 + nl + el + cl;
  }
  return out;
}
const txt = u8 => new TextDecoder().decode(u8);

/* CSV を読む（試験用・RFC 4180） */
function parseCsv(s) {
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\r' && s[i + 1] === '\n') { row.push(f); rows.push(row); row = []; f = ''; i++; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}

const TMP = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'export-zip-'));
function cleanup() { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} }
process.on('exit', cleanup);

/* ── 架空の事業者の書き出し（データベースの export_begin・export_page の返す形と同じ）── */
const B = {
  run_id: 7, started_at: '2026-10-26T01:23:45.678+00:00', tenant_id: '00000000-0000-4000-8000-00000000000c',
  tenant_name: '試験用 書き出し事業者', actor_email: 'c-admin@example.com', total: 6,
  tables: [
    { name: 'kv_entries', scope: 'tenant', count: 2, comment: '同期データの本体', columns: [
      { name: 'tenant_id', type: 'uuid' }, { name: 'key', type: 'text' }, { name: 'rev', type: 'integer' }, { name: 'data', type: 'jsonb', comment: '' }] },
    { name: 'master_residents', scope: 'tenant', count: 3, comment: '入居者マスタの写し', columns: [
      { name: 'tenant_id', type: 'uuid' }, { name: 'source_id', type: 'text' }, { name: 'name', type: 'text' }, { name: 'target_apps', type: 'ARRAY' }, { name: 'active', type: 'boolean' }] },
    { name: 'tenants', scope: 'self', count: 1, comment: '', columns: [{ name: 'id', type: 'uuid' }, { name: 'name', type: 'text' }] },
    { name: 'audit_log', scope: 'tenant', count: 0, comment: '操作の記録', columns: [{ name: 'id', type: 'bigint' }] }
  ]
};
const DATA = {
  kv_entries: [
    { tenant_id: B.tenant_id, key: 'care_schedule_v2', rev: 3, data: { '名前': '試験 太郎', '改行': '1行目\n2行目', '引用': '"a",b', '数': 1.5, '空': null, '並び': [1, 2, 3] } },
    { tenant_id: B.tenant_id, key: 'wsday_2026-10-01', rev: 1, data: {} }
  ],
  master_residents: [
    { tenant_id: B.tenant_id, source_id: 'X001', name: '試験 花子', target_apps: ['a', 'b,c'], active: true },
    { tenant_id: B.tenant_id, source_id: 'X002', name: '=1+1', target_apps: [], active: false },
    { tenant_id: B.tenant_id, source_id: 'X003', name: '-架空 𠮷野', target_apps: null, active: null }
  ],
  tenants: [{ id: B.tenant_id, name: B.tenant_name }],
  audit_log: []
};
const GASR = [
  { id: 'weight', title: '体重管理', ok: true, count: 2, unit: '記録', note: '',
    parts: { residents: [{ id: 'r1', name: '架空 一郎' }], records: [{ id: 'w1', kg: 50.5 }, { id: 'w2', kg: '+3' }], thresholds: { warn: 2 } } },
  { id: 'ws', title: '統合同期', ok: true, count: 1, unit: 'キー', parts: { entries: { 'care_schedule_v2': { key: 'care_schedule_v2', rev: 2, data: { events: [] } } } } },
  { id: 'geno', title: 'ジェノグラム', ok: false, count: 0, note: 'この端末の接続設定に無い' }
];

console.log('\n— 1・2. 架空の事業者を ZIP にして読み戻す —');
{
  const b = box();
  const files = b.SUAccountsExport._buildFiles(B, DATA, GASR);
  const when = new Date(2026, 9, 26, 10, 23, 46);
  const bytes = b.SUExport.zip(files, when);
  const zpath = path.join(TMP, 'export.zip');
  fs.writeFileSync(zpath, Buffer.from(bytes));

  const z = unzip(Buffer.from(bytes));
  const names = Object.keys(z).sort();
  t('ZIP の中身の一覧（説明書き・目録・表ごとの JSON と CSV・GAS の読めた系統だけ）',
    JSON.stringify(names) === JSON.stringify([
      'README.txt', 'db/audit_log.csv', 'db/audit_log.json', 'db/kv_entries.csv', 'db/kv_entries.json',
      'db/master_residents.csv', 'db/master_residents.json', 'db/tenants.csv', 'db/tenants.json',
      'gas/weight.json', 'gas/weight__records.csv', 'gas/weight__residents.csv', 'gas/weight__thresholds.csv',
      'gas/ws.json', 'gas/ws__entries.csv', 'manifest.json'].sort()), names);
  t('全部のファイルが「圧縮なし・名前は UTF-8」の印', Object.values(z).every(f => f.method === 0 && f.flags === 0x0800), '');
  const back = {};
  B.tables.forEach(tb => { back[tb.name] = JSON.parse(txt(z['db/' + tb.name + '.json'].data)); });
  t('読み戻し: データベースの全部の表の JSON が元のデータと同じ（日本語・改行・引用符・小数・null・配列・外字）',
    JSON.stringify(back) === JSON.stringify(DATA), '');
  t('読み戻し: GAS の分も応答のまま戻る', JSON.stringify(JSON.parse(txt(z['gas/weight.json'].data))) === JSON.stringify(GASR[0].parts), '');
  const man = JSON.parse(txt(z['manifest.json'].data));
  t('目録: 書き出しの番号・人・事業者・表ごとの件数・GAS の系統の可否が入る',
    man.run_id === 7 && man.actor_email === 'c-admin@example.com' && man.tenant_id === B.tenant_id &&
    man.db.map(d => d.table + ':' + d.count).join(',') === 'kv_entries:2,master_residents:3,tenants:1,audit_log:0' &&
    man.gas.map(g => g.id + ':' + g.ok + ':' + g.count).join(',') === 'weight:true:2,ws:true:1,geno:false:0', man);
  t('目録に合言葉・接続先の URL は入らない', !/token|script\.google|exec/i.test(txt(z['manifest.json'].data)), '');
  const rd = txt(z['README.txt'].data);   // TextDecoder は先頭の BOM を外して読む（BOM は下で生のバイトで確かめる）
  const rdBom = z['README.txt'].data[0] === 0xEF && z['README.txt'].data[1] === 0xBB && z['README.txt'].data[2] === 0xBF;
  t('説明書き: 事業者・人・番号・件数・表の説明・列・個人情報の注意・入っていないもの',
    rdBom && rd.includes('試験用 書き出し事業者') && rd.includes('c-admin@example.com') && rd.includes('書き出しの番号: 7') &&
    rd.includes('合計 6 行') && rd.includes('【kv_entries】 2 行（この事業者の行だけ）') && rd.includes('同期データの本体') &&
    rd.includes('data（jsonb）') && rd.includes('【tenants】 1 行（この事業者の1行だけ）') && rd.includes('（説明なし）') &&
    rd.includes('個人情報がそのまま入っています') && rd.includes('ジェノグラム') && rd.includes('入っていません: この端末の接続設定に無い') &&
    rd.includes('申送ビューア') && rd.includes('token'), rd.slice(0, 400));
  const mr = parseCsv(txt(z['db/master_residents.csv'].data));
  t('CSV: 見出しは表の列の順', mr[0].join('|') === 'tenant_id|source_id|name|target_apps|active', mr[0]);
  t('CSV: 行の数は表の行の数＋見出し', mr.length === 4, mr.length);
  t('CSV: 配列は JSON の文字・カンマを含む値も1つのセル', mr[1][3] === '["a","b,c"]', mr[1]);
  t("CSV: 先頭が = や - の値は ' を付けて式にしない", mr[2][2] === "'=1+1" && mr[3][2] === "'-架空 𠮷野", [mr[2][2], mr[3][2]]);
  t('CSV: null は空のセル・真偽は true/false', mr[3][3] === '' && mr[3][4] === '' && mr[1][4] === 'true' && mr[2][4] === 'false', mr[3]);
  const kv = parseCsv(txt(z['db/kv_entries.csv'].data));
  t('CSV: JSON の値（改行・引用符入り）は1つのセルで、JSON として読み戻せる', JSON.stringify(JSON.parse(kv[1][3])) === JSON.stringify(DATA.kv_entries[0].data), kv[1][3]);
  const wr = parseCsv(txt(z['gas/weight__records.csv'].data));
  t("CSV: GAS の記録も表になり、先頭が + の値には ' が付く", wr[0].join('|') === 'id|kg' && wr[2][1] === "'+3", wr);
  const we = parseCsv(txt(z['gas/ws__entries.csv'].data));
  t('CSV: キー→中身の形は「キー」の列と、中身の1段目の列になる', we[0][0] === 'キー' && we[1][0] === 'care_schedule_v2' && we[0].includes('rev'), we);
  const audit = parseCsv(txt(z['db/audit_log.csv'].data));
  t('CSV: 行の無い表も見出しだけは入る', audit.length === 1 && audit[0][0] === 'id', audit);

  /* ほかの道具で開けるか */
  try {
    const py = execFileSync('python3', ['-I', '-c',
      'import sys,zipfile,json\nz=zipfile.ZipFile(sys.argv[1])\nbad=z.testzip()\n' +
      'print(json.dumps({"bad":bad,"names":sorted(z.namelist()),"kv":json.loads(z.read("db/kv_entries.json").decode("utf-8"))},ensure_ascii=False))', zpath]).toString();
    const r = JSON.parse(py);
    t('Python の zipfile: 壊れたファイル無し（CRC が合う）・名前が同じ', r.bad === null && JSON.stringify(r.names) === JSON.stringify(names), r.bad);
    t('Python の zipfile: 中身を読み戻すと元のデータと同じ', JSON.stringify(r.kv) === JSON.stringify(DATA.kv_entries), '');
  } catch (e) { t('Python の zipfile で開ける', false, String(e.message).slice(0, 200)); }
  try {
    const out = execFileSync('unzip', ['-t', zpath]).toString();
    t('unzip -t: 全部 OK', /No errors detected/.test(out) && (out.match(/  OK/g) || []).length === names.length, out.slice(-120));
  } catch (e) { t('unzip -t で確かめられる', false, String(e.message).slice(0, 200)); }
}

console.log('\n— 3. CSV —');
{
  const b = box();
  const c = b.SUExport.csv([{ a: 'x', b: 'y"z' }, { a: '@SUM(1)', c: '\t1' }]);
  t('BOM 付き・CRLF・最後も改行', c.startsWith('﻿a,b,c\r\n') && c.endsWith('\r\n'), c);
  t('引用符は2つに重ねて包む', c.includes('x,"y""z",'), c);
  t("@ とタブで始まる値に ' が付く", c.includes("'@SUM(1),,'\t1"), c);
  t('列は出てきた順にそろう（後から出た列は後ろ）', JSON.stringify(b.SUExport.columnsOf([{ a: 1 }, { b: 2, a: 3 }])) === '["a","b"]', '');
  t('tableOf: オブジェクトの配列・値の配列・キーと中身・それ以外', JSON.stringify(b.SUExport.tableOf([1, 'x'])) === '[{"値":1},{"値":"x"}]' &&
    JSON.stringify(b.SUExport.tableOf({ k: 1 })) === '[{"キー":"k","中身":1}]' && b.SUExport.tableOf('x') === null && b.SUExport.tableOf(null) === null, '');
  const long = b.SUExport.csv([{ a: 'x'.repeat(40000) }]);
  t('Excel のセルに入らない長さ（32,000 字超）は「JSON を見て」と書く（切れた値を見せない）', long.includes('（長すぎるため JSON の方を見てください：40000 字）') && long.length < 200, long.length);
  const zp = b.SUExport.zipParts([{ name: 'a.txt', data: 'abc' }], new Date(2026, 0, 1));
  const z1 = b.SUExport.zip([{ name: 'a.txt', data: 'abc' }], new Date(2026, 0, 1));
  t('部分の並び（画面が Blob にする形）をつなぐと、1つの ZIP と同じバイト列', Buffer.concat(zp.map(x => Buffer.from(x))).equals(Buffer.from(z1)), '');
  t('数え方: 配列の長さ（配列でないものは0）', JSON.stringify(b.SUExport.counts({ a: [1, 2], b: [], c: null })) === '{"a":2,"b":0,"c":0}', '');
}

console.log('\n— 4. ZIP の名前 —');
{
  const b = box();
  const bad = ['../x.json', '/x.json', 'a/../b.json', 'x', 'db/表.json', 'a\\b.json', 'a//b.json', 'db/.json', ''];
  const leaked = bad.filter(n => { try { b.SUExport.zip([{ name: n, data: '1' }]); return true; } catch (e) { return false; } });
  t('よその階層・日本語・区切りの崩れた名前は ZIP にしない（' + bad.length + '通り）', leaked.length === 0, leaked);
  let dup = false; try { b.SUExport.zip([{ name: 'a.txt', data: '1' }, { name: 'a.txt', data: '2' }]); } catch (e) { dup = true; }
  t('同じ名前を2つ入れない', dup, '');
  t('CRC-32 が決まりどおり（"123456789" → cbf43926）', b.SUExport.crc32(new TextEncoder().encode('123456789')).toString(16) === 'cbf43926', '');
  t('表の名前は ZIP の名前の規則に入る（データベースの表の名前は英小文字・数字・_ だけ）',
    ['kv_entries', 'master_residents_care', 'export_runs'].every(n => b.SUExport.NAME_RE.test('db/' + n + '.json')), '');
}

console.log('\n— 5. GAS の読み方 —');
(async () => {
  const calls = [];
  const store = {
    su_sync_common: JSON.stringify({ endpoint: 'https://script.google.com/macros/s/WS/exec', token: 'tok-ws' }),
    wtmgr_api_url: 'https://script.google.com/macros/s/WT/exec', wtmgr_api_token: '',
    'genogram:cloudCfg': JSON.stringify({ gasUrl: 'https://script.google.com/macros/s/GE/exec', gasToken: 'tok-ge' }),
    rmaster_cfg: JSON.stringify({ url: 'https://script.google.com/macros/s/MA/exec', token: 'tok-ma' }),
    adm_cfg: JSON.stringify({ url: 'https://evil.example/exec', token: 'tok-adm' }),
    med_cfg: JSON.stringify({ url: 'https://script.google.com/macros/s/MED/exec', token: 'tok-med' })
  };
  const fetch = (url, opt) => {
    calls.push({ url, opt });
    const body = JSON.parse(opt.body);
    let res;
    if (url.includes('/WS/')) res = { ok: true, entries: { care_schedule_v2: { key: 'care_schedule_v2', rev: 1 } } };
    else if (url.includes('/MED/')) res = body.action === 'getAll'
      ? { ok: true, serverTime: '2026-11-07T00:00:00Z', meds: [{ masterId: 'X1' }, { masterId: 'X2' }], events: [{ eventId: 'e1' }], dict: [{ tagId: 't1' }] }
      : { ok: false, error: '不明なaction' };
    else if (url.includes('/WT/')) res = { ok: true, residents: [{ id: 'r1' }], records: [{ id: 'w1' }, { id: 'w2' }], thresholds: {} };
    else if (url.includes('/GE/')) res = { ok: false, error: 'この図は権限がありません（架空の断りの文・氏名入り）' };
    else if (url.includes('/MA/')) res = body.action === 'getRoster' ? { roster: [{ id: 'X1' }, { id: 'X2' }, { id: 'X3' }] }
      : (body.id === 'X2' ? { error: '認証エラー' } : { record: { id: body.id, name: '架空' } });
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(res) });
  };
  const b = box({ fetch, AbortController, localStorage: { getItem: k => (k in store ? store[k] : null) } });
  /* readGas は外に出していないので、同じ関数を _GAS と _cfg から回す（画面の run と同じ順番・同じ判定） */
  const src = SRC_A.slice(SRC_A.indexOf('async function readGas'), SRC_A.indexOf('function stamp('));
  vm.runInContext('var GAS = SUAccountsExport._GAS, cfg = SUAccountsExport._cfg, RE_GAS = /^https:\\/\\/script\\.google\\.com\\/.*\\/exec(\\?|#|$)/;' + src + ';this.readGas = readGas;', b);
  const steps = [];
  const out = await b.readGas((n, all, title) => steps.push(n + '/' + all));
  const by = {}; out.forEach(g => { by[g.id] = g; });
  t('9つの系統を順に読む', steps.join(',') === '1/9,2/9,3/9,4/9,5/9,6/9,7/9,8/9,9/9' && out.length === 9, steps);
  /* 薬学管理（2026-11-07 代表者の決定 案C・A）: 接続設定の med_cfg がある時だけ、読み取りの getAll を1回だけ送る */
  const medCalls = calls.filter(c => c.url.includes('/MED/'));
  t('薬学管理: getAll を1回だけ送る（書く操作は送らない）', medCalls.length === 1 && JSON.parse(medCalls[0].opt.body).action === 'getAll' &&
    JSON.parse(medCalls[0].opt.body).token === 'tok-med', medCalls.map(c => c.opt.body));
  t('薬学管理: 今の薬・変更の出来事・危険のタグをそのまま入れ、今の薬の行を数える', by.med.ok && by.med.count === 2 && by.med.unit === '人分' &&
    by.med.parts.meds.length === 2 && by.med.parts.events.length === 1 && by.med.parts.dict.length === 1 && !('ok' in by.med.parts), by.med);
  t('統合同期: pull でキーの数を数える', by.ws.ok && by.ws.count === 1 && by.ws.parts.entries.care_schedule_v2.rev === 1, by.ws);
  t('体重管理: 合言葉なし（サーバー側で未設定の運用）でも読む・記録の数を数える', by.weight.ok && by.weight.count === 2, by.weight);
  t('入居者マスタ: 名簿のあと1人ずつ読む・1人読めなくても残りは残し、読めなかった数を書く', by.master.ok && by.master.count === 2 &&
    by.master.parts.residents.length === 2 && by.master.parts.roster.length === 3 && /1 件は読めなかった/.test(by.master.note) &&
    calls.filter(c => c.url.includes('/MA/')).length === 4, by.master);
  t('ジェノグラム: 断られたら「入っていない」・断りの文（氏名が混ざりうる）は記録に写さない',
    !by.geno.ok && by.geno.count === 0 && !/権限がありません/.test(by.geno.note) && !by.geno.parts, by.geno);
  t('入居申込・調整: 接続先が Google の /exec でなければ送らない', !by.adm.ok && !calls.some(c => c.url.includes('evil')), by.adm);
  t('接続設定に無い系統（訓練計画・排泄・過去シフト）は送らない', ['tp', 'haiben', 'analyzer'].every(k => !by[k].ok && /接続設定に無い/.test(by[k].note)), '');
  t('送り方は su-data-gas.js と同じ（POST・text/plain・redirect follow）',
    calls.every(c => c.opt.method === 'POST' && c.opt.headers['Content-Type'] === 'text/plain;charset=utf-8' && c.opt.redirect === 'follow'), '');
  t('合言葉は本文の token だけ（URL に載せない）',
    calls.every(c => !/tok-/.test(c.url)) && JSON.parse(calls[0].opt.body).token === 'tok-ws', calls.map(c => c.url));
  /* 排泄ケア記録: 控えのシートへ移した古い記録も、getArchive をページ分けで読んで入れる（2026-10-28） */
  for (const mode of ['new', 'old', 'refuse']) {
    const hc = [];
    const arcRows = Array.from({ length: 7001 }, (_, i) => ({ id: 'a' + i, date: '2026-01-01' }));
    const hfetch = (url, opt) => {
      const body = JSON.parse(opt.body); hc.push(body);
      let res;
      if (body.action === 'getAll') res = { ok: true, residents: [{ id: 1 }], records: [{ id: 'h1' }, { id: 'h2' }], cfg: {} };
      else if (body.action === 'getArchive') res = mode === 'old' ? { ok: false, error: 'unknown action: getArchive' }
        : mode === 'refuse' ? { ok: false, error: 'サーバーで処理できませんでした（架空）' }
        : { ok: true, total: arcRows.length, offset: body.offset, archivedBefore: '2026-04-11', records: arcRows.slice(body.offset, body.offset + body.limit).concat(body.offset === 0 ? [{ id: 'h1', date: '2026-01-01' }] : []) };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(res) });
    };
    const hb = box({ fetch: hfetch, AbortController, localStorage: { getItem: k => ({ hbcr_api_url: 'https://script.google.com/macros/s/HB/exec', hbcr_api_token: 'tok-hb' })[k] || null } });
    vm.runInContext('var GAS = SUAccountsExport._GAS, cfg = SUAccountsExport._cfg, RE_GAS = /^https:\\/\\/script\\.google\\.com\\/.*\\/exec(\\?|#|$)/;' + src + ';this.readGas = readGas;', hb);
    const hout = await hb.readGas(() => {});
    const h = hout.find(g => g.id === 'haiben');
    if (mode === 'new') {
      t('排泄: 控えのシートの記録を5000行ずつ全部読み、件数に足す（2+7001・getAll と同じ id の h1 は重ねない）',
        h.ok && h.count === 7003 && h.parts.archive.length === 7001 && new Set(h.parts.archive.map(r => r.id)).size === 7001 &&
        h.parts.archivedBefore === '2026-04-11' && h.parts.records.length === 2 && hc.filter(c => c.action === 'getArchive').length === 2, { count: h.count, n: hc.length });
    } else if (mode === 'refuse') {
      t('排泄: 控えだけ断られた時は getAll の分を残し、「控えの分は読めなかった」と書く（断りの文は写さない）',
        h.ok && h.count === 2 && !('archive' in h.parts) && /読めなかった/.test(h.note) && !/架空/.test(h.note), { count: h.count, note: h.note });
    } else {
      t('排泄: 控えの口を知らない旧い GAS では、今までどおり getAll の分だけ（控えは足さない）',
        h.ok && h.count === 2 && !('archive' in h.parts), { count: h.count, ok: h.ok });
    }
  }
  /* 入居申込・調整: 段2の印（ADMISSION_READ_CLOSED）で GAS が台帳の get を断った時は「切り替え済み」と書く（2026-11-08） */
  {
    const afetch = (url, opt) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(
      { ok: false, error: '入居申込・調整の台帳は新しい保存先へ移りました（架空）', code: 'adm_read_closed' }) });
    const ab = box({ fetch: afetch, AbortController, localStorage: { getItem: k => (k === 'adm_cfg' ? JSON.stringify({ url: 'https://script.google.com/macros/s/ADM/exec', token: 'tok-adm' }) : null) } });
    vm.runInContext('var GAS = SUAccountsExport._GAS, cfg = SUAccountsExport._cfg, RE_GAS = /^https:\\/\\/script\\.google\\.com\\/.*\\/exec(\\?|#|$)/;' + src + ';this.readGas = readGas;', ab);
    const aout = await ab.readGas(() => {});
    const a = aout.find(g => g.id === 'adm');
    t('入居申込・調整: 台帳の読み口を断る印の断り（adm_read_closed）は「切り替え済み（db/adm_docs）」と書き、断りの文は写さない',
      a && !a.ok && /切り替え済み/.test(a.note) && /db\/adm_docs/.test(a.note) && !/架空/.test(a.note), a);
  }
  /* 過去シフト分析: 切り替えた後に GAS が読み取りも断る（sa_switched）時は「切り替え済み（db/sa_entries）」と書く（2026-11-08） */
  {
    const sfetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ error: '切り替え済み（架空）', code: 'sa_switched' }) });
    const sb = box({ fetch: sfetch, AbortController, localStorage: { getItem: k => (k === 'shiftanalyzer:v1:cloud' ? JSON.stringify({ url: 'https://script.google.com/macros/s/SA/exec', token: 'tok-sa' }) : null) } });
    vm.runInContext('var GAS = SUAccountsExport._GAS, cfg = SUAccountsExport._cfg, RE_GAS = /^https:\\/\\/script\\.google\\.com\\/.*\\/exec(\\?|#|$)/;' + src + ';this.readGas = readGas;', sb);
    const sout = await sb.readGas(() => {});
    const a = sout.find(g => g.id === 'analyzer');
    t('過去シフト分析: 切り替え済みの断り（sa_switched）は「切り替え済み（db/sa_entries）」と書き、断りの文は写さない',
      a && !a.ok && /切り替え済み/.test(a.note) && /db\/sa_entries/.test(a.note) && !/架空/.test(a.note), a);
  }
  /* 統合同期の pull だけは長く待つ（5分）。ほかの系統は今までどおり 90 秒（2026-11-08） */
  {
    const waits = [];
    const wfetch = (url, opt) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(opt.body).action === 'pull' ? { ok: true, entries: { a: 1 } } : { ok: true, data: null }) });
    const wb = box({ fetch: wfetch, AbortController, setTimeout: (fn, ms) => { waits.push(ms); return 0; }, clearTimeout: () => {},
      localStorage: { getItem: k => (k === 'su_sync_common' ? JSON.stringify({ endpoint: 'https://script.google.com/macros/s/WS/exec', token: 'tok-ws' }) : null) } });
    vm.runInContext('var GAS = SUAccountsExport._GAS, cfg = SUAccountsExport._cfg, RE_GAS = /^https:\\/\\/script\\.google\\.com\\/.*\\/exec(\\?|#|$)/;' + src + ';this.readGas = readGas;', wb);
    await wb.readGas(() => {});
    t('統合同期の pull は 300000 ミリ秒（5分）まで待つ', waits.includes(300000), waits);
    t('GAS の上限の 6 分（360000）より短い', !waits.some(ms => ms >= 360000), waits);
  }
  /* データベースの1ページが時間の上限（57014）を超えた時だけ、同じ続きの印から行数を小さくして読み直す（2026-11-08） */
  {
    const rsrc = SRC_A.slice(SRC_A.indexOf('  var PAGE = 2000;'), SRC_A.indexOf('  async function readPage(') ) +
      SRC_A.slice(SRC_A.indexOf('  async function readPage('), SRC_A.indexOf('\n  }\n', SRC_A.indexOf('  async function readPage(')) + 4);
    const run = async (codes) => {
      const calls = [];
      const c = { rpc: (fn, a) => { calls.push(a); const code = codes[calls.length - 1]; return Promise.resolve(code ? { error: { code } } : { data: { rows: [1], next: null } }); } };
      const rb = box({});
      vm.runInContext(rsrc + ';this.readPage = readPage;', rb);
      const r = await rb.readPage(c, 9, 'kv_history', { id: 5 });
      return { r, calls };
    };
    let x = await run([]);
    t('時間切れが無ければ 2000 行で1回だけ読む', x.calls.length === 1 && x.calls[0].p_limit === 2000 && !x.r.error, x.calls);
    x = await run(['57014']);
    t('1回時間切れなら、同じ続きの印から 500 行で読み直す', x.calls.length === 2 && x.calls[1].p_limit === 500 && JSON.stringify(x.calls[1].p_after) === '{"id":5}' && x.calls[1].p_run === 9 && !x.r.error, x.calls);
    x = await run(['57014', '57014', '57014', '57014']);
    t('読み直しは最大3回（2000→500→125→30）で、だめなら時間切れのまま返す', x.calls.map(c => c.p_limit).join(',') === '2000,500,125,30' && x.r.error && x.r.error.code === '57014', x.calls.map(c => c.p_limit));
    x = await run(['42501']);
    t('時間切れ以外の断り（権限など）は読み直さない', x.calls.length === 1 && x.r.error.code === '42501', x.calls.length);
  }
  const SRC_GAS = fs.readFileSync(path.join(ROOT, 'su-data-gas.js'), 'utf8');
  t('su-data-gas.js の post の形（ヘッダー・redirect）がこのファイルと同じ文',
    SRC_GAS.includes("headers: { 'Content-Type': 'text/plain;charset=utf-8' }") && SRC_A.includes("headers: { 'Content-Type': 'text/plain;charset=utf-8' }") &&
    SRC_GAS.includes("redirect: 'follow'") && SRC_A.includes("redirect: 'follow'"), '');

  console.log('\n— 6. 画面の守り —');
  const HTML = fs.readFileSync(path.join(ROOT, 'accounts.html'), 'utf8');
  t('画面のコードに innerHTML を使わない', !/innerHTML|outerHTML|insertAdjacentHTML/.test(SRC_A + SRC_X), '');
  t('console.log を足していない', !/console\.log/.test(SRC_A + SRC_X), '');
  t('CSP: GAS の2つの宛先だけ足した（ほかは今までどおり self と Supabase）',
    /connect-src https:\/\/jhbernqawjrzqwrmqrih\.supabase\.co wss:\/\/jhbernqawjrzqwrmqrih\.supabase\.co https:\/\/script\.google\.com https:\/\/script\.googleusercontent\.com;/.test(HTML) &&
    /script-src 'self';/.test(HTML), '');
  t('部品の読み込みは accounts.js より前', HTML.indexOf('su-export.js?v=') < HTML.indexOf('accounts-export.js?v=') && HTML.indexOf('accounts-export.js?v=') < HTML.indexOf('accounts.js?v='), '');
  t('書き出しの枠は最初は隠れている（管理者と分かってから出す）', /<section class="cd" id="sec-export" hidden>/.test(HTML), '');
  /* 2026-10-26: export_begin は暗号化の有無と理由を渡す形（0025）になったので、呼び出しの目印は「c.rpc('export_begin',」 */
  const BEGIN = SRC_A.indexOf("c.rpc('export_begin',");
  t('現場の端末では書き出さない（su_device_role が field なら止める）', BEGIN > 0 && /role === 'field'/.test(SRC_A) && SRC_A.indexOf("role === 'field'") < BEGIN &&
    SRC_A.indexOf('if (isField())') > 0 && SRC_A.indexOf('if (isField())') < BEGIN, BEGIN);
  t('始める前に個人情報の注意で確かめる', BEGIN > 0 && SRC_A.indexOf('confirm(') < BEGIN, BEGIN);

  console.log('\n— 7. 入らないものの説明（画面・確かめの窓・説明書き・使い方が、戻せるかの試験の一覧とそろっている・2026-12-26）—');
  (function () {
    /* 正本は、戻せるかの試験（check/import_e2e.mjs）の「書き出しに入らない表（OUT_TABLES）・箱（OUT_SCHEMAS）・Supabase が持つ箱（PLATFORM）」。
       下の表は、その1つずつに「説明に書く語」か「書かない理由（skip）」を持つ。
         ・一覧に足したのに下の表に無い物がある → 落ちる（説明に書くか、書かない理由を書くかを決める）
         ・一覧に無い物を、説明が「入らない」と書いている → 落ちる（書き出しに入れた物を、説明から外し忘れた時）
       readme … 説明書きの行の初めの文にある語／name … その行に書く表・箱の名前／screen … 画面の「入らないもの」の語／help … 使い方の行の語 */
    const EXPLAIN = {
      'table:^payroll_': { readme: '給与', name: 'payroll_', screen: '給与', help: '給与' },
      'schema:kitchen': { readme: '厨房アプリ', name: 'kitchen', screen: '厨房アプリ', help: '厨房アプリ' },
      'schema:kitchen_private': { readme: '厨房アプリ', name: 'kitchen_private', screen: '厨房アプリ', help: '厨房アプリ' },
      'schema:voice': { readme: '話して残す', name: 'voice', screen: '話して残す', help: '話して残す' },
      'schema:private': { readme: '仕組みの内部の領域', name: 'private', screen: '合言葉・鍵の類' },
      'schema:mode_mark': { skip: '記録ではない（切り替えの印の写し。印の表から作り直せる）' },
      'platform:auth': { readme: 'ログインの仕組み', name: 'auth', screen: 'ログインの仕組み' },
      'platform:storage': { readme: '添付したファイル', name: 'Storage', screen: '添付したファイル', help: '添付したファイル' },
      'platform:cron': { skip: '記録ではない（定時の仕事の予定と結果）' },
      'platform:realtime': { skip: '記録ではない（知らせを配る仕組み）' },
      'platform:vault': { skip: '鍵の金庫（合言葉・鍵の類として説明に書いてある）' },
      'platform:extensions': { skip: '記録ではない（データベースの拡張）' }
    };
    const SRC_I = fs.readFileSync(path.join(ROOT, 'check', 'import_e2e.mjs'), 'utf8');
    const cut = (re) => (SRC_I.match(re) || [''])[0];
    let keys = [];
    try {
      const o = vm.runInNewContext(cut(/^const OUT_TABLES = \[[\s\S]*?\];$/m) + '\n' + cut(/^const OUT_SCHEMAS = \{[\s\S]*?^\};$/m) + '\n' +
        cut(/^const PLATFORM = \[[\s\S]*?\];$/m) + '\n' +
        '({ t: OUT_TABLES.map(function (x) { return x[0].source; }), s: Object.keys(OUT_SCHEMAS), p: PLATFORM.slice() })', { createHash: function () {} });
      keys = o.t.map(x => 'table:' + x).concat(o.s.map(x => 'schema:' + x), o.p.map(x => 'platform:' + x));
    } catch (e) { keys = []; }
    const has = (pre, n) => keys.filter(k => k.indexOf(pre) === 0).length >= n;
    if (!t('戻せるかの試験の「入らない表・箱」の一覧を読めた（表 1 つ以上・箱 3 つ以上・Supabase が持つ箱 2 つ以上）',
      has('table:', 1) && has('schema:', 3) && has('platform:', 2), keys)) {
      console.log('    （一覧の書き方が変わった時は、上の読み取り（cut の3つの型）を直す。下の表の行は消さない。残りの確かめは飛ばした）');
      return;
    }
    const noRow = keys.filter(k => !EXPLAIN[k]);
    t('一覧の表・箱は、どれも「説明に書く語」か「書かない理由」を持つ', noRow.length === 0, noRow);
    const stale = Object.keys(EXPLAIN).filter(k => keys.indexOf(k) < 0);
    t('一覧から外れた表・箱の行が、この試験に残っていない（書き出しに入れた物は、説明からも外す）', stale.length === 0, stale);
    const told = keys.filter(k => EXPLAIN[k] && !EXPLAIN[k].skip);
    const word = (txt, n) => new RegExp('(^|[^A-Za-z_])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z_]|$)').test(txt);   // 名前は前後の区切りつきで探す（kitchen が kitchen_private に当たらない）
    const first = (x) => x.split('。')[0];   // 「何が入らないか」は初めの文。入る物の断りはその後ろに書く

    /* 説明書き: 画面と同じ組み立て（_buildFiles）で作った物の「■ 入っていないもの」から終わりまでだけを見る */
    const bx = box();
    const rd7 = String(bx.SUAccountsExport._buildFiles(B, DATA, GASR).filter(f => f.name === 'README.txt')[0].data);   // ZIP に入れる前の文字（頭に BOM）
    const at = rd7.indexOf('■ 入っていないもの');
    const sec = at >= 0 ? rd7.slice(at) : '';
    const HD = '〔データベース（Supabase）の側で入らないもの〕', HG = '〔Google（GAS）の側で読んでいないもの〕';
    const dbPart = sec.indexOf(HD) > 0 && sec.indexOf(HG) > sec.indexOf(HD) ? sec.slice(sec.indexOf(HD), sec.indexOf(HG)) : '';
    const lines = dbPart.split('\r\n').filter(x => x.indexOf('・') === 0).map(x => x.slice(1));
    const dbl = Array.from(bx.SUExport.NOT_IN_DB);   // { what 何が入らないか, note 断り, line 説明書きの1行 }
    t('説明書きに「入っていないもの」の節があり、最後の節で、「全部の控えになりません」と書く',
      at > 0 && rd7.lastIndexOf('■ ') === at && sec.indexOf('この書き出しだけでは、全部の控えになりません。') > 0, at);
    t('説明書き: データベースの側と Google の側を分けて書き、Google の側には「切り替えた種類はデータベースの表に入っている」と書く',
      !!dbPart && sec.slice(sec.indexOf(HG)).indexOf('新しい保存先（データベース）へ切り替えた種類と、データベースへ写している種類は、その分が上のデータベースの表に入っています（添付したファイルを除く）。') > 0 &&
      sec.slice(sec.indexOf(HG)).indexOf('・申送ビューア') > 0 && dbPart.indexOf('申送ビューア') < 0, '');
    t('説明書きの Google の側: 申し送りの正本を Google と言い切らない（写した分とケアログに書いた申し送りは、データベースの表に入っていると書く）',
      sec.indexOf('正本は Google') < 0 &&
      sec.slice(sec.indexOf(HG)).indexOf('・申送ビューアの、Google のスプレッドシートにある申し送り（入居者ごとに抜き出す読み口だけで、全部を読む口が無い）。データベースへ写した分と、ケアログに書いた申し送りは、上のデータベースの表に入っています') > 0, '');
    t('データベースの側の行（NOT_IN_DB）は、説明書きのデータベースの側に1回ずつ出て、ほかの行は合言葉・鍵の類の列の1行だけ',
      dbl.length >= 3 && dbl.every(x => x.what && lines.filter(y => y === x.line).length === 1) && lines.length === dbl.length + 1, [dbl.length, lines.length]);
    /* 「何が入らないか」の文そのもの（同じ行に別の物を足す・減らすを見つけるため。文を変える時は、実物と突き合わせてからここも直す） */
    const WHAT = [
      'ログインの仕組みの中身（Supabase が管理する領域 auth の、パスワード・2段階認証の登録など）',
      '添付したファイル（ファイル置き場 Storage にある、職員マスタ・入居申込・調整・採用管理の書類、証の写し、設備・修繕の記録の写真や書類）',
      '仕組みの内部の領域（private）にある物（設定と合言葉の類・回数の控え、端末の登録と取り消し・2段階認証を外した記録、勤怠の「記録されていない打刻」の控え、体重の記録を取り消した・完全に消した時の印）',
      '給与（月の給与・賞与・年末調整・口座など、名前が payroll_ で始まる表の全部）',
      '厨房アプリの記録（別の領域 kitchen・kitchen_private）',
      '「話して残す」の録音と下書き（別の領域 voice）'
    ];
    t('説明書きの「何が入らないか」の文は、決めた6つのまま（足す・減らす時は、実物と突き合わせてからここも直す）',
      JSON.stringify(dbl.map(x => x.what)) === JSON.stringify(WHAT), dbl.map(x => x.what).filter(w => WHAT.indexOf(w) < 0).map(w => w.slice(0, 16)));
    const hit = (x, k) => x.what.indexOf(EXPLAIN[k].readme) >= 0 && word(x.what, EXPLAIN[k].name);
    const missR = told.filter(k => !dbl.some(x => hit(x, k)));
    t('説明書き: 入らない表・箱のどれにも、「何が入らないか」に語と表・箱の名前のある行がある（名前で探せる）', told.length >= 3 && missR.length === 0, missR);
    const extraR = dbl.filter(x => !told.some(k => hit(x, k)));
    t('説明書き: 一覧に無い物を「入らない」と書いた行が無い', extraR.length === 0, extraR.map(x => x.what.slice(0, 20)));
    const PAY = fs.readFileSync(path.join(ROOT, 'payroll.html'), 'utf8');
    const payNote = (dbl.filter(x => x.what.indexOf('給与') === 0)[0] || { note: '' }).note;
    t('説明書きの給与の行は、書き出せる所（給与の画面にあるタブ「振込と書き出し」）と、それでも全部の控えにならないことを書く',
      payNote.indexOf('「振込と書き出し」') > 0 && payNote.indexOf('全部の控えにはなりません') > 0 &&
      />振込と書き出し<\/button>/.test(PAY) && />賞与<\/button>/.test(PAY) && />年末調整<\/button>/.test(PAY), payNote.slice(0, 30));
    /* 取り違えやすい「入る物」の断りと、箱 private の中の業務の記録は、文そのものを留める（箱の中の1つずつは、一覧からは分からない。
       書き出しに入れる・外すを変えた時は、ここと説明の文を一緒に直す） */
    const KIN = fs.readFileSync(path.join(ROOT, 'kintai.html'), 'utf8');
    const privWhat = (dbl.filter(x => word(x.what, 'private'))[0] || { what: '' }).what;
    t('説明書きの箱 private の行は、端末の登録と取り消し・2段階認証を外した記録・勤怠の「記録されていない打刻」の控えを書く（呼び名は勤怠の画面と同じ）',
      ['端末の登録と取り消し', '2段階認証を外した記録', '勤怠の「記録されていない打刻」の控え'].every(w => privWhat.indexOf(w) > 0) &&
      /aria-label="記録されていない打刻"/.test(KIN), privWhat.slice(0, 30));
    const notes = dbl.map(x => x.note);
    t('説明書きの「入る物」の断り（使える人の一覧とアプリの使える人・メニューの設定／顔写真と家族構成図の絵／確定した申し送り）は、そのままの文で書く',
      notes.indexOf('使える人の一覧（メールアドレス・役割）と、アプリの使える人・メニューの設定は入っています') >= 0 &&
      notes.indexOf('入居者の顔写真と家族構成図の絵は、表の中にあるので入っています') >= 0 &&
      notes.indexOf('決めた日数で消えます。確定した申し送りは、ケアログの記録として入っています') >= 0, notes.filter(Boolean).length);
    t('説明書き: 合言葉・鍵の類の列の行に、打刻のはじめのパスコードのもと（誕生日・今までの番号）は入っていて、本人が決めたパスコードは入っていないことを書く',
      lines.some(x => x.indexOf('合言葉・鍵の類の列（名前に token') === 0 &&
        /。勤怠の打刻のはじめのパスコードのもと（職員マスタの誕生日・今までの番号）は、この名前に当たらないので入っています。本人が決めた打刻のパスコードは入っていません$/.test(x)), '');

    /* 画面: コメントを除いた書き出しの欄の中・隠れた入れ物の外・「全データを書き出す」のボタンより前（押す前に読める） */
    const noCom = (h) => h.replace(/<!--[\s\S]*?-->/g, '');
    const H7 = noCom(HTML);
    const s0 = H7.indexOf('<section class="cd" id="sec-export"');
    const SEC = s0 >= 0 ? H7.slice(s0, H7.indexOf('</section>', s0)) : '';
    const mU = SEC.match(/<ul\b[^>]*\bid="ex-not"[^>]*>([\s\S]*?)<\/ul>/);
    const items = mU ? (mU[1].match(/<li>[\s\S]*?<\/li>/g) || []).map(x => x.replace(/<[^>]+>/g, '')) : [];
    const pre = mU ? SEC.slice(0, SEC.indexOf(mU[0])) : '';
    t('画面: 書き出しの欄に「入らないもの」の一覧（ul#ex-not）がある', !!mU && items.length >= 3, items.length);
    t('画面: 一覧のすぐ前の段落が「入らないもの（この書き出しだけでは、全部の控えになりません）」', /<b>入らないもの<\/b>（この書き出しだけでは、全部の控えになりません）<\/p>\s*$/.test(pre), pre.slice(-60));
    /* 一覧を包んでいる入れ物（開いたままのタグ）を積み重ねで求め、隠す物（hidden・aria-hidden・template・dialog・details）が無いことを見る。
       見える div で包むのは構わない。書き出しの欄そのもの（管理者にだけ出すための hidden）は数えない */
    const VOID = /^(br|hr|img|input|meta|link|source|wbr|col|area|base|embed|track)$/;
    const stack = [];
    pre.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (m, close, name, attr) => {
      name = name.toLowerCase();
      if (VOID.test(name) || /\/\s*$/.test(attr)) return m;
      if (close) { const k = stack.map(x => x.name).lastIndexOf(name); if (k >= 0) stack.length = k; }
      else stack.push({ name, tag: m });
      return m;
    });
    const hides = (tag) => /\shidden[\s>=]/.test(tag) || /\saria-hidden\s*=\s*["']?true/.test(tag) || /^<(template|dialog|details)\b/i.test(tag);
    const wraps = stack.slice(1);   // 0 番目は書き出しの欄そのもの
    const ulTag = mU ? mU[0].slice(0, mU[0].indexOf('>') + 1) : '';
    t('画面: 一覧は、書き出しの欄の中で隠れていない（包んでいる入れ物にも一覧そのものにも、隠す印が無い）',
      !!mU && stack.length >= 1 && /id="sec-export"/.test(stack[0].tag) && !wraps.some(x => hides(x.tag)) && !hides(ulTag),
      { 包んでいる入れ物: wraps.map(x => x.name), 一覧: ulTag.slice(0, 40) });
    t('画面: 一覧は「全データを書き出す」のボタンより前にある', !!mU && SEC.indexOf(mU[0]) < SEC.indexOf('id="b-export"') && SEC.indexOf('id="b-export"') > 0, '');
    const scr = told.filter(k => EXPLAIN[k].screen);
    const missS = scr.filter(k => !items.some(x => first(x).indexOf(EXPLAIN[k].screen) >= 0));
    t('画面の「入らないもの」に、入らない表・箱の語が全部ある（初めの文に）', scr.length >= 3 && missS.length === 0, missS);
    /* 箱 private にある業務の記録の項目だけは、語が別なので文そのもので許す（説明書きの private の行と同じ3つ） */
    const PRIV_ITEM = '端末の登録と取り消し・2段階認証を外した記録と、勤怠の「記録されていない打刻」の控え';
    const extraS = items.filter(x => !scr.some(k => first(x).indexOf(EXPLAIN[k].screen) >= 0) && !(keys.indexOf('schema:private') >= 0 && x === PRIV_ITEM));
    t('画面の「入らないもの」に、一覧に無い物を書いた項目が無い', items.length > 0 && extraS.length === 0, extraS.map(x => x.slice(0, 16)));
    t('画面の「入らないもの」に、箱 private にある業務の記録の項目がある（説明書きと同じ3つ）', items.indexOf(PRIV_ITEM) >= 0, '');
    /* 項目の文そのもの（同じ項目に別の物を足す・減らすを見つけるため。文を変える時は、実物と突き合わせてからここも直す） */
    const ITEMS = [
      '給与（月の給与・賞与・年末調整・口座）',
      '厨房アプリの記録',
      '「話して残す」の録音と下書き',
      '添付したファイル（職員マスタ・入居申込・調整・採用管理の書類、証の写し、設備・修繕の記録の写真や書類）。入居者の顔写真と家族構成図の絵は入ります',
      'ログインの仕組みの中身（パスワード・2段階認証の登録）と、合言葉・鍵の類（本人が決めた打刻のパスコードを含む）。使える人の一覧と、アプリの使える人・メニューの設定は入ります',
      PRIV_ITEM
    ];
    t('画面の「入らないもの」の項目は、決めた6つの文のまま（足す・減らす時は、実物と突き合わせてからここも直す）',
      JSON.stringify(items) === JSON.stringify(ITEMS), items.filter(x => ITEMS.indexOf(x) < 0).map(x => x.slice(0, 16)));
    t('画面の「入る物」の断り（顔写真と家族構成図の絵／使える人の一覧とアプリの使える人・メニューの設定）は、そのままの文で書く',
      items.some(x => /^添付したファイル（[^。]*）。入居者の顔写真と家族構成図の絵は入ります$/.test(x)) &&
      items.some(x => /^ログインの仕組みの中身（[^。]*）と、合言葉・鍵の類（本人が決めた打刻のパスコードを含む）。使える人の一覧と、アプリの使える人・メニューの設定は入ります$/.test(x)), '');
    t('画面: くわしい一覧の場所（README.txt の「入っていないもの」）を、一覧のすぐ後に書く',
      /<\/ul>\s*(?:<\/div>\s*)*<p class="muted">[^<]*README\.txt[^<]*「入っていないもの」[^<]*<\/p>/.test(SEC), '');
    const ALL = /全部の表と|全部のデータ|すべてのデータ|すべての表|全部の控えになります/;
    t('画面の説明は「全部の表」と言い切らない（入らないものを除く、と書く）',
      !ALL.test(SEC.replace(/<[^>]+>/g, '')) && SEC.indexOf('（下の「入らないもの」を除く全部）') > 0 &&
      SEC.indexOf('（下の「入らないもの」を除く全部）') < SEC.indexOf('id="ex-not"'), '');
    t('押した時の確かめの窓も「全部のデータ」と言い切らない（暗号化する・しないの両方）',
      !ALL.test(SRC_A) && SRC_A.split('この事業者のデータ（画面の「入らないもの」を除く）を、1つの ZIP にして').length === 3, '');

    /* 使い方: コメントを除いた使える人の管理の節の中の、「全データの書き出しをします」の行の「…は入りません。」の文だけを見る */
    const HELP = noCom(fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8'));
    const h0 = HELP.indexOf('<section class="cd hs" id="sec-accounts"');
    const HS = h0 >= 0 ? HELP.slice(h0, HELP.indexOf('</section>', h0)) : '';
    const li = (HS.match(/<li>全データの書き出しをします[^\n]*<\/li>/) || [''])[0].replace(/<[^>]+>/g, '');
    const sent = li.split('。').filter(x => x.indexOf('入りません') >= 0);
    const body = sent.length === 1 && /は入りません$/.test(sent[0]) ? sent[0].replace(/は入りません$/, '') : '';
    const parts = body ? body.split('・') : [];
    const hk = told.filter(k => EXPLAIN[k].help);
    const missH = hk.filter(k => !parts.some(x => x.indexOf(EXPLAIN[k].help) >= 0));
    const extraH = parts.filter(x => !hk.some(k => x.indexOf(EXPLAIN[k].help) >= 0));
    t('使い方: 「…は入りません。」の1文に、入らないもの（給与・厨房アプリ・話して残す・添付したファイル）が全部あり、一覧に無い物を書いていない',
      hk.length >= 3 && parts.length >= 3 && missH.length === 0 && extraH.length === 0, [missH, extraH]);
    t('使い方: くわしい使い方に「全部の控えになりません」と、一覧の場所を書く',
      /<li>全データの書き出しだけでは、全部の控えになりません。[^\n]*README\.txt[^\n]*<\/li>/.test(HS) && !ALL.test(HS.replace(/<[^>]+>/g, '')), '');
  })();

  console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✗ 例外 ' + e.stack); process.exit(1); });
