/* 給与の画面の「過去の明細（freee）」のタブ（payroll-freee-archive.js と payroll.js のつなぎ）の試験（2026-12-19 新設・設計 v2）
   実行: node check/unit/payroll_freee_archive_test.js
   守りたいこと:
     1. 純関数: 月の一覧・回の明細・人で見るの形の確かめ（形の違う行は捨てる）・合計・探す・回の名前
     2. 取り込むファイルの形: 版 1 だけ・5MB と 5000件で断る・白い一覧の鍵だけ・鍵の重複は全体で断る・1件も送らない
     3. 束の分け方（50件ずつ）と、p_dry の答えから回ごとに「新しく入る・すでにある・中身が違う」を数える
     4. 捨てる: payroll.js の mask・showLock・showGate の3か所で reset を呼ぶ。遅れて届いた答えは世代で捨てる
     5. esc: 外から来た値（氏名・従業員番号・項目の名前・備考）は全部 esc を通す
     6. タブのホワイトリスト: TABS に freee（設定の前）・読み戻しと切り替えは同じ決まり・端末に残すのはタブの名前だけ・console に出さない
     7. 関数の無い DB では準備中の文だけ・取り込みはアカウントの管理者だけ
   ★架空の職員（見本 一 など）と架空の金額だけ */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const fnBody = (src, name, next) => src.slice(src.indexOf('function ' + name + '('), next ? src.indexOf(next, src.indexOf('function ' + name + '(') + 1) : undefined);

const A = require(path.join(ROOT, 'payroll-freee-archive.js'));
const T = A._test;
const SRC = read('payroll-freee-archive.js'), J = read('payroll.js'), H = read('payroll.html');

/* 架空の明細 */
function slip(o) {
  return Object.assign({ name: '見本 一', emp_num: 'X001', fixed: true, start_date: '2025-01-01', closing_date: '2025-01-31', pay_calc_type: 'monthly',
    gross: 250000, taxable: 240000, deduct: 45000, net: 205000, transfer: 205000,
    payments: [{ name: '基本給', amount: 240000 }, { name: '通勤手当', amount: 10000 }], deductions: [{ name: '健康保険料', amount: 12000 }],
    employer: [{ name: '健康保険料（会社）', amount: 12000 }], attendances: [{ name: '出勤日数', amount: 20, time: null }], overtime: [{ name: '残業', amount: 5000, time: 3.5, code: 'ot' }], remark: null }, o || {});
}
const row = (kind, pd, id, o) => ({ kind, pay_date: pd, emp_id: id, data: slip(o) });

console.log('\n— 1. 純関数 —');
{
  const m = T.normMonths({ months: [{ kind: 'salary', pay_date: '2025-02-25', n: 30, gross: 7000000, unfixed: 2 }, { kind: 'bonus', pay_date: '2025-07-10', n: '31', gross: 9e6, unfixed: 0 },
    { kind: 'salary', pay_date: '2025-01-24', n: 29, gross: 6e6, unfixed: 0 }, { kind: 'other', pay_date: '2025-03-25' }, { kind: 'salary', pay_date: '2025-02-30' }, null, { kind: 'salary', pay_date: '2026-01-23', n: 1, gross: 1, unfixed: 0 }] });
  t('月の一覧: 形の違う行を捨て、支給日の昇順', m.length === 4 && m[0].pay_date === '2025-01-24' && m[2].kind === 'bonus' && m[1].unfixed === 2 && m[2].n === 31, m);
  t('月の一覧: 答えが壊れていても空', T.normMonths(null).length === 0 && T.normMonths({ months: 'x' }).length === 0);
  t('年の一覧は新しい順', JSON.stringify(T.yearsOf(m)) === '[2026,2025]');
  const rs = T.roundsOfYear(m, 2025);
  t('回の名前: 給与は支給月・賞与は「賞与 M/D」', rs.map((r) => r.label).join(',') === '1月,2月,賞与 7/10', rs.map((r) => r.label));
  const rs2 = T.roundsOfYear([{ kind: 'salary', pay_date: '2025-03-10' }, { kind: 'salary', pay_date: '2025-03-25' }], 2025);
  t('同じ月に給与の回が2つある時は M/D で分ける', rs2.map((r) => r.label).join(',') === '3/10 支給,3/25 支給', rs2.map((r) => r.label));
  t('回の見出し', T.roundTitle('salary', '2025-02-25') === '2025年2月支給の給与（支給日 2025年2月25日）' && T.roundTitle('bonus', '2025-07-10') === '2025年 賞与（支給日 2025年7月10日）');

  const rows = T.normRows({ rows: [{ emp_id: 3, data: slip({ name: '見本 三', emp_num: 'X003', fixed: false }) }, { emp_id: 1, data: slip() }, { emp_id: 2, data: slip({ name: '見本 二', emp_num: '' }) },
    { emp_id: 1, data: slip({ name: '二重' }) }, { emp_id: 0, data: slip() }, { emp_id: '4', data: slip() }, { emp_id: 5, data: 'x' }] });
  t('回の明細: 番号の形が違う・同じ番号の2つ目は捨てる・番号の無い人は後ろ（同じなら id の順）', rows.map((r) => r.emp_id).join(',') === '1,3,2,5', rows.map((r) => r.emp_id));
  t('回の明細: 中身の無い行は0円・名前なしで描ける形', rows[3].gross === 0 && rows[3].name === '' && Array.isArray(rows[3].payments));
  t('回の明細: 未確定の印は fixed:false の時だけ', rows[1].fixed === false && rows[0].fixed === true && rows[3].fixed === true);
  const tt = T.totalsOf(rows);
  t('回の合計: 人数・総支給・控除・差引・未確定の数', tt.n === 4 && tt.gross === 750000 && tt.deduct === 135000 && tt.net === 615000 && tt.unfixed === 1, tt);
  t('探す: 氏名の一部（空白は無視）', T.filterRows(rows, '見本 三').length === 1 && T.filterRows(rows, '見本三').length === 1);
  t('探す: 従業員番号の一部（大文字小文字を区別しない）', T.filterRows(rows, 'x00').length === 2 && T.filterRows(rows, '').length === 4);
  const big = T.normSlip(9, slip({ payments: Array.from({ length: 100 }, (_, i) => ({ name: 'あ'.repeat(50) + i, amount: i })) }));
  t('明細の行は80行・名前40字まで（描く時の上限）', big.payments.length === 80 && big.payments[0].name.length === 40);
  const pr = T.normPerson({ rows: [{ kind: 'bonus', pay_date: '2025-07-10', name: '見本 一', emp_num: 'X001', fixed: true, gross: 300000, deduct: 50000, net: 250000 },
    { kind: 'salary', pay_date: '2025-01-24', name: '見本 一', emp_num: 'X001', fixed: false, gross: 250000, deduct: 45000, net: 205000 }, { kind: 'x', pay_date: '2025-01-01' }] });
  t('人で見る: 形の違う行を捨て、支給日の順', pr.length === 2 && pr[0].pay_date === '2025-01-24' && pr[0].fixed === false);
}

console.log('\n— 2. 取り込むファイルの形 —');
{
  const file = (rows, o) => JSON.stringify(Object.assign({ v: 1, made_at: '2026-12-19T10:00:00+09:00', rows }, o || {}));
  const ok = T.parseFile(file([row('salary', '2025-01-24', 1), row('salary', '2025-01-24', 2, { name: '見本 二', emp_num: 'X002' }), row('bonus', '2025-07-10', 1)]));
  t('形の合うファイルは読める', ok.ok === true && ok.rows.length === 3 && ok.madeAt.indexOf('2026-12-19') === 0, ok);
  t('頭の BOM があっても読める', T.parseFile('﻿' + file([row('salary', '2025-01-24', 1)])).ok === true);
  t('JSON でないファイルは断る', T.parseFile('氏名,金額').ok === false);
  t('版が 1 でないファイルは断る', T.parseFile(file([row('salary', '2025-01-24', 1)], { v: 2 })).ok === false && T.parseFile(JSON.stringify({ rows: [] })).ok === false);
  t('5000件を超えるファイルは読まずに断る', T.parseFile(JSON.stringify({ v: 1, rows: new Array(5001).fill(0) })).ok === false && T.MAX_ROWS === 5000);
  t('5MB を超えるファイルは読む前に断る', T.sizeOk(5 * 1024 * 1024) === true && T.sizeOk(5 * 1024 * 1024 + 1) === false && T.sizeOk(undefined) === false);
  t('明細が0件のファイルは断る', T.parseFile(file([])).ok === false);
  const bads = [
    ['種類', Object.assign(row('salary', '2025-01-24', 1), { kind: 'extra' })],
    ['支給日', Object.assign(row('salary', '2025-01-24', 1), { pay_date: '2025-02-30' })],
    ['番号0', Object.assign(row('salary', '2025-01-24', 1), { emp_id: 0 })],
    ['番号の文字', Object.assign(row('salary', '2025-01-24', 1), { emp_id: '1' })],
    ['sha を送る', Object.assign(row('salary', '2025-01-24', 1), { sha: 'abc' })],
    ['知らない鍵', row('salary', '2025-01-24', 1, { bank: '1234567' })],
    ['氏名61字', row('salary', '2025-01-24', 1, { name: 'あ'.repeat(61) })],
    ['番号21字', row('salary', '2025-01-24', 1, { emp_num: 'X'.repeat(21) })],
    ['fixed の文字', row('salary', '2025-01-24', 1, { fixed: 'true' })],
    ['小数の金額', row('salary', '2025-01-24', 1, { gross: 100.5 })],
    ['81行', row('salary', '2025-01-24', 1, { payments: Array.from({ length: 81 }, () => ({ name: 'a', amount: 1 })) })],
    ['行の知らない鍵', row('salary', '2025-01-24', 1, { payments: [{ name: 'a', amount: 1, note: 'x' }] })],
    ['行の名前41字', row('salary', '2025-01-24', 1, { deductions: [{ name: 'a'.repeat(41), amount: 1 }] })],
    ['備考501字', row('salary', '2025-01-24', 1, { remark: 'a'.repeat(501) })],
    ['16KB を超える', row('salary', '2025-01-24', 1, { payments: Array.from({ length: 80 }, () => ({ name: 'あ'.repeat(40), amount: 123456 })), deductions: Array.from({ length: 80 }, () => ({ name: 'い'.repeat(40), amount: 123456 })) })],
  ];
  bads.forEach(([n, r]) => { const p = T.parseFile(file([row('salary', '2025-01-24', 9), r])); t('形が違えば1件も読まない: ' + n, p.ok === false && p.badN === 1 && p.bad[0].at === 2 && !p.rows, p); });
  t('氏名・金額は空でなくても0円・番号なしは通す（emp_num は空でもよい）', T.rowErr(row('salary', '2025-01-24', 1, { emp_num: '', gross: 0, deduct: 0, net: 0 })) === '');
  t('負の金額は通す（調整の月）', T.rowErr(row('salary', '2025-01-24', 1, { net: -1000 })) === '');
  const dup = T.parseFile(file([row('salary', '2025-01-24', 1), row('salary', '2025-01-24', 2), row('salary', '2025-01-24', 1, { gross: 1 })]));
  t('同じ人・同じ回の明細が2つあれば（束をまたいでも）1件も読まない', dup.ok === false && dup.dupN === 1 && dup.dup[0].at === 3 && dup.dup[0].first === 1, dup);
  t('jsonb の文字の形の大きさ（鍵の後と区切りに空白）', T.pgText({ a: [1, 2], b: 'x' }) === '{"a": [1, 2], "b": "x"}' && T.utf8Len('あa') === 4);
}

console.log('\n— 3. 束の分け方と dry の数え方 —');
{
  const rows = [];
  for (let i = 1; i <= 123; i++) rows.push(row(i <= 100 ? 'salary' : 'bonus', i <= 100 ? '2025-01-24' : '2025-07-10', i, { gross: 1000 }));
  const c = T.chunks(rows);
  t('50件ずつ（123件は 50・50・23）', T.CHUNK === 50 && c.length === 3 && c[0].length === 50 && c[2].length === 23 && c.flat().length === 123);
  const g = T.groupRounds(rows);
  t('回ごとの件数と総支給の合計', g.length === 2 && g[0].n === 100 && g[0].gross === 100000 && g[1].kind === 'bonus' && g[1].n === 23);
  const st = T.stOf({ rows: [{ kind: 'salary', pay_date: '2025-01-24', emp_id: 1, st: 'same' }, { kind: 'salary', pay_date: '2025-01-24', emp_id: 2, st: 'diff' }, { kind: 'bonus', pay_date: '2025-07-10', emp_id: 101, st: 'new' },
    { kind: 'salary', pay_date: '2025-01-24', emp_id: 3, st: 'weird' }, { kind: 'salary', pay_date: 'x', emp_id: 4, st: 'new' }] });
  const tl = T.tally(rows, st);
  t('dry の答えを回ごとに数える（形の違う答えは数えない＝確かめられなかった数）', tl.total.same === 1 && tl.total.diff === 1 && tl.total['new'] === 1 && tl.total.none === 120 && tl.rounds[0].st.diff === 1 && tl.rounds[1].st['new'] === 1, tl.total);
  t('中身が違う明細の一覧（入れない）', tl.diffs.length === 1 && tl.diffs[0].emp_id === 2);
}

console.log('\n— 4. 捨てる・世代 —');
{
  ['mask', 'showLock', 'showGate'].forEach((f) => {
    const next = { mask: 'function paintMasked', showLock: 'function pinVal', showGate: 'function showField' }[f];
    t('payroll.js の ' + f + ' で過去の明細を捨てる（fzReset）', /fzReset\(\);/.test(fnBody(J, f, next)));
  });
  t('fzReset は部品の reset を呼ぶ', /function fzReset\(\) \{ try \{ if \(FZ\(\)\) FZ\(\)\.reset\(\); \}/.test(J));
  t('「読み直す」は過去の明細のタブでは部品の reload だけ（金額を隠している間は読まない）', /if \(tab === 'freee'\) \{ if \(FZ\(\) && view === 'app' && !masked\) FZ\(\)\.reload\(fzCtx\(\)\); return; \}/.test(J));
  t('ファイルの change は fileStray の後で、タブとアカウントの管理者で守る', J.indexOf("id === 'fz-file'") > J.indexOf('if (fileStray(e.target)) return;') && /tab === 'freee' && \(id !== 'fz-file' \|\| isAcctAdmin\(\)\)/.test(J));
  t('描き分けは月の給与の読み込み（!bs）の枝より前・月の知らせの帯に巻き込まない', J.indexOf("else if (tab === 'freee') h = FZ()") < J.indexOf('else if (!bs) h = loadErr') && /if \(notice && tab !== 'freee'\) h \+= /.test(J));
  t('ファイルの欄の種類は引数（既定は CSV のまま）', /function fileSlot\(id, multiple, maxw, accept\)/.test(J) && /esc\(accept \|\| '\.csv,text\/csv'\)/.test(J) && /ctx\.fileSlot\(id, false, true, '\.json,application\/json'\)/.test(SRC));
  t('操作の記録の表示名に3つを足した', /freee_slips_put: '/.test(J) && /freee_slips_view: '/.test(J) && /freee_slips_person: '/.test(J));
}

/* 偽の ctx で動かす（通信は手で答える） */
function mkCtx(o) {
  const calls = [], pend = [];
  const ctx = Object.assign({
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    yen: (n) => (n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('ja-JP'),
    paint: () => { ctx.painted++; }, painted: 0, note: () => {}, fail: (e) => { ctx.failed.push(e); }, failed: [], isAcctAdmin: () => true, live: () => true,
    rpc: (name, args) => new Promise((res, rej) => { calls.push({ name, args }); pend.push({ name, args, res, rej }); }),
  }, o || {});
  ctx.calls = calls; ctx.pend = pend;
  return ctx;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const pending = (async () => {
  console.log('\n— 4b. 遅れて届いた答えを捨てる（動かして確かめる） —');
  A.reset();
  let ctx = mkCtx();
  A.html(ctx); await tick();
  t('開くと月の一覧だけを読む（回の明細は押した時だけ）', ctx.calls.length === 1 && ctx.calls[0].name === 'payroll_freee_slips_months' && JSON.stringify(ctx.calls[0].args) === '{}');
  A.reset();
  ctx.pend[0].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 2, gross: 500000, unfixed: 0 }] }); await tick();
  t('reset の後に届いた月の一覧は捨てる', T.state().months === null);
  ctx = mkCtx(); A.html(ctx); await tick();
  ctx.pend[0].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 2, gross: 500000, unfixed: 0 }, { kind: 'bonus', pay_date: '2025-07-10', n: 1, gross: 300000, unfixed: 0 }] }); await tick();
  t('月の一覧が届くと一番新しい年を選ぶ', T.state().year === 2025 && T.state().months.length === 2);
  A.onClick(ctx, 'fz-pick', { getAttribute: (k) => ({ 'data-kind': 'salary', 'data-pd': '2025-01-24' })[k] }); await tick();
  t('回を押すと get を p_kind・p_pay_date で読む', ctx.calls[1].name === 'payroll_freee_slips_get' && ctx.calls[1].args.p_kind === 'salary' && ctx.calls[1].args.p_pay_date === '2025-01-24');
  A.onClick(ctx, 'fz-pick', { getAttribute: (k) => ({ 'data-kind': 'bonus', 'data-pd': '2025-07-10' })[k] }); await tick();
  ctx.pend[1].res({ ok: true, rows: [{ emp_id: 1, data: slip({ name: '古い答え' }) }] }); await tick();
  t('別の回を押した後に届いた前の回の答えは捨てる', T.state().rows === null && T.state().sel.kind === 'bonus');
  ctx.pend[2].res({ ok: true, rows: [{ emp_id: 1, data: slip() }, { emp_id: 2, data: slip({ name: '見本 二', emp_num: 'X002', fixed: false }) }] }); await tick();
  t('今の回の答えは使う', T.state().rows.length === 2);
  A.onClick(ctx, 'fz-person', { getAttribute: () => '2' }); await tick();
  t('氏名を押すと人で見る（p_emp_id は数）', ctx.calls[3].name === 'payroll_freee_slips_person' && ctx.calls[3].args.p_emp_id === 2);
  A.onClick(ctx, 'fz-back', { getAttribute: () => null });
  ctx.pend[3].res({ ok: true, rows: [{ kind: 'salary', pay_date: '2025-01-24', name: '見本 二', emp_num: 'X002', fixed: false, gross: 1, deduct: 0, net: 1 }] }); await tick();
  t('「回の一覧へ戻る」の後に届いた人の答えは捨てる', T.state().person === null);
  A.onClick(ctx, 'fz-person', { getAttribute: () => '2' }); await tick();
  A.reset();
  ctx.pend[4].res({ ok: true, rows: [] }); await tick();
  t('reset で読んだ明細と人を全部捨てる', T.state().rows === null && T.state().person === null && T.state().months === null && T.state().sel === null);

  console.log('\n— 5. esc —');
  A.reset(); ctx = mkCtx(); A.html(ctx); await tick();
  ctx.pend[0].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 1, gross: 1, unfixed: 1 }] }); await tick();
  A.onClick(ctx, 'fz-pick', { getAttribute: (k) => ({ 'data-kind': 'salary', 'data-pd': '2025-01-24' })[k] }); await tick();
  const X = '<img src=x onerror=alert(1)>';
  ctx.pend[1].res({ ok: true, rows: [{ emp_id: 7, data: slip({ name: X, emp_num: '"><b>', fixed: false, remark: X, payments: [{ name: X, amount: 1 }], attendances: [{ name: X, amount: 1, time: 2 }], employer: [{ name: '<script>', amount: 2 }] }) }] }); await tick();
  A.onClick(ctx, 'fz-open', { getAttribute: () => '7' });
  let out = A.html(ctx);
  t('氏名・番号・項目・備考の危ない文字は全部 esc を通す', out.indexOf('<img') < 0 && out.indexOf('<script>') < 0 && out.indexOf('"><b>') < 0 && out.indexOf('&lt;img src=x') > 0);
  t('未確定の札と内訳の5つの区画（残業は時間と金額（円））', out.indexOf('freee で未確定') > 0 && /<th class="num">時間<\/th><th class="num">金額（円）<\/th>/.test(out) && ['支給', '控除', '勤怠', '残業', '会社負担'].every((s) => out.indexOf('>' + s + '</h3>') > 0));
  t('開くボタンは aria-expanded を持つ', /data-act="fz-open" data-emp="7" aria-expanded="true"/.test(out));
  A.onClick(ctx, 'fz-person', { getAttribute: () => '7' }); await tick();
  ctx.pend[2].res({ ok: true, rows: [{ kind: 'salary', pay_date: '2025-01-24', name: X, emp_num: X, fixed: true, gross: 1, deduct: 0, net: 1 }] }); await tick();
  out = A.html(ctx);
  t('人で見るの値も esc・「回の一覧へ戻る」がある', out.indexOf('<img') < 0 && out.indexOf('回の一覧へ戻る') > 0);
  t('部品は HTML を入れない（innerHTML・insertAdjacentHTML・document.write なし）', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(SRC));

  console.log('\n— 7. 関数の無い DB・取り込みの出し分け —');
  A.reset(); ctx = mkCtx(); A.html(ctx); await tick();
  ctx.pend[0].rej({ code: 'PGRST202', message: 'Could not find the function' }); await tick();
  out = A.html(ctx);
  t('関数の無い DB では「過去の明細はまだ使えません（データベースの準備中）」だけ', out.indexOf('過去の明細はまだ使えません（データベースの準備中）。') > 0 && out.indexOf('fz-file') < 0 && ctx.calls.length === 1);
  t('関数の無い DB の判定は 42883・PGRST202・42P01・PGRST205', ['42883', 'PGRST202', '42P01', 'PGRST205'].every((c) => T.noDb({ code: c })) && !T.noDb({ code: '42501' }));
  A.reset(); ctx = mkCtx(); A.html(ctx); await tick();
  ctx.pend[0].rej({ code: '42501', message: 'permission denied' }); await tick();
  t('権限（42501）は給与の画面の fail に渡す（覆い・鍵に倒れる）', ctx.failed.length === 1 && ctx.failed[0].code === '42501');
  A.reset(); ctx = mkCtx({ isAcctAdmin: () => false }); A.html(ctx); await tick();
  ctx.pend[0].res({ ok: true, months: [] }); await tick();
  out = A.html(ctx);
  t('記録が無い時の文・アカウントの管理者でなければ取り込みを出さない', out.indexOf('過去の明細はまだありません。') > 0 && out.indexOf('fz-file') < 0);
  const ctxA = mkCtx(); A.reset(); A.html(ctxA); await tick(); ctxA.pend[0].res({ ok: true, months: [] }); await tick();
  t('アカウントの管理者には取り込みの欄（.json）を出す', /freee の明細のファイルを取り込む/.test(A.html(ctxA)));
  A.onChange(ctx, { id: 'fz-file', files: [{ name: 'a.json', size: 10, text: () => Promise.resolve('{}') }], value: 'x' }); await tick();
  t('管理者でない人がファイルを選んでも読まない', T.state().imp === null && ctx.calls.length === 1);

  console.log('\n— 3b. 取り込みを動かす（dry → 送る・途中で断られたら止める） —');
  A.reset(); ctx = mkCtx(); A.html(ctx); await tick(); ctx.pend[0].res({ ok: true, months: [] }); await tick();
  const rows = []; for (let i = 1; i <= 120; i++) rows.push(row('salary', '2025-01-24', i));
  const text = JSON.stringify({ v: 1, rows });
  A.onChange(ctx, { id: 'fz-file', files: [{ name: '過去の明細.json', size: text.length, text: () => Promise.resolve(text) }], value: 'x' }); await tick(); await tick();
  const dry = ctx.calls.filter((c) => c.name === 'payroll_freee_slips_put');
  t('dry は p_dry:true・1束50件で送る（sha は送らない）', dry.length === 1 && dry[0].args.p_dry === true && dry[0].args.p_rows.length === 50 && !('sha' in dry[0].args.p_rows[0]) && Object.keys(dry[0].args).sort().join() === 'p_dry,p_rows');
  const ans = (c, st) => ({ ok: true, dry: c.args.p_dry, n_new: 0, n_same: 0, n_diff: 0, rows: c.args.p_rows.map((r) => ({ kind: r.kind, pay_date: r.pay_date, emp_id: r.emp_id, st: st(r) })) });
  const st = (r) => (r.emp_id <= 10 ? 'same' : r.emp_id === 11 ? 'diff' : 'new');
  for (let k = 0; k < 3; k++) { const p = ctx.pend[ctx.pend.length - 1]; p.res(ans(p, st)); await tick(); await tick(); }
  const im = T.state().imp;
  t('dry の答えで回ごとに数える（新しく入る 109・すでにある 10・中身が違う 1）', im && im.dry && im.dry.total['new'] === 109 && im.dry.total.same === 10 && im.dry.total.diff === 1, im && im.dry && im.dry.total);
  t('dry の後もまだ書かない（p_dry:false は送っていない）', ctx.calls.filter((c) => c.name === 'payroll_freee_slips_put' && c.args.p_dry === false).length === 0);
  out = A.html(ctx);
  t('「送る（新しく入る 109 件）」と中身が違う明細の一覧', out.indexOf('送る（新しく入る 109 件）') > 0 && out.indexOf('中身が違う明細（入れません・書き換えません）') > 0);
  A.onClick(ctx, 'fz-imp-go', {}); await tick(); await tick();
  let p = ctx.pend[ctx.pend.length - 1];
  t('送るは p_dry:false で50件ずつ・dry で「新しく入る」だった行だけ（すでにある・中身が違うは送らない）', p.args.p_dry === false && p.args.p_rows.length === 50 && p.args.p_rows.every((r) => r.emp_id > 11));
  p.res({ ok: true, dry: false, n_new: 39, n_same: 10, n_diff: 1, rows: [] }); await tick(); await tick();
  p = ctx.pend[ctx.pend.length - 1];
  p.rej(new Error('Failed to fetch')); await tick(); await tick();
  const se = T.state().imp.sendErr;
  t('途中で失敗したら止めて、何件まで送ったかを出す（送るのは新しく入る 109 件）', se && se.done === 50 && se.total === 109 && se.unsure === true && se.got['new'] === 39 && ctx.calls.filter((c) => c.name === 'payroll_freee_slips_put' && c.args.p_dry === false).length === 2, se);
  out = A.html(ctx);
  t('答えが届かずに止めた文: 確かめられた件数と「送ったか確かめられなかった分があります。同じファイルを選ぶと確かめ直します」', out.indexOf('109 件のうち 50 件') > 0 && out.indexOf('送ったか確かめられなかった分があります。同じファイルを選ぶと確かめ直します') > 0);
  A.onClick(ctx, 'fz-imp-cancel', {});
  A.onChange(ctx, { id: 'fz-file', files: [{ name: 'a.json', size: text.length, text: () => Promise.resolve(text) }], value: 'x' }); await tick(); await tick();
  p = ctx.pend[ctx.pend.length - 1];
  p.res({ ok: false, error: 'notadmin' }); await tick();
  t('notadmin は覆いにせず文で出す', T.state().imp.dryErr === '取り込みはアカウントの管理者だけができます。' && ctx.failed.length === 0);
  A.onChange(ctx, { id: 'fz-file', files: [{ name: 'big.json', size: 6 * 1024 * 1024, text: () => { throw new Error('読んではいけない'); } }], value: 'x' }); await tick();
  t('5MB を超えるファイルは読まずに断る（画面）', /5MB まで/.test(T.state().imp.err));
  { let rd; A.onChange(ctx, { id: 'fz-file', files: [{ name: 'a.json', size: text.length, text: () => new Promise((r) => { rd = r; }) }], value: 'x' }); await tick();
    t('（前提）ファイルを読んでいる途中', T.state().imp && T.state().imp.reading === true && typeof rd === 'function');
    A.reset(); const nBefore = ctx.calls.length; rd(text); await tick(); await tick();
    t('読み終える前に reset したら、読み終えても送らずに捨てる', T.state().imp === null && ctx.calls.length === nBefore); }

  console.log('\n— 8. 形の確かめは DB（統合 0234）と同じ（厳しすぎも緩すぎもしない） —');
  {
    const M = 9999999999;   /* DB（0102 の payroll_yen・0234 の行の確かめ）の数をそのまま書く */
    t('上限の数は1つの定数（9999999999）', M === 9999999999 && (SRC.match(/9999999999/g) || []).length === 1);
    const ok = (o) => T.rowErr(row('salary', '2025-01-24', 1, o)) === '';
    t('emp_num が null でも通す', ok({ emp_num: null }));
    t('emp_num が無くても通す', T.rowErr({ kind: 'salary', pay_date: '2025-01-24', emp_id: 1, data: (() => { const d = slip(); delete d.emp_num; return d; })() }) === '');
    t('start_date・closing_date・pay_calc_type・remark が null でも通す', ok({ start_date: null, closing_date: null, pay_calc_type: null, remark: null }));
    t('残業の code が整数でも null でも通す', ok({ overtime: [{ name: '残業', amount: 1, time: 1, code: 12 }] }) && ok({ overtime: [{ name: '残業', amount: 1, time: 1, code: null }] }) && ok({ overtime: [{ name: '残業', amount: 1, time: 1, code: -3 }] }));
    t('残業の code が小数・真偽・大きすぎる整数なら断る', !ok({ overtime: [{ name: '残業', code: 1.5 }] }) && !ok({ overtime: [{ name: '残業', code: true }] }) && !ok({ overtime: [{ name: '残業', code: M + 1 }] }));
    t('氏名が空なら断る（1字から）', !ok({ name: '' }) && ok({ name: 'あ' }) && ok({ name: 'あ'.repeat(60) }));
    t('氏名の字数は1字ずつ数える（組の字を2つに数えない）', ok({ name: '𠮷'.repeat(60) }) && !ok({ name: '𠮷'.repeat(61) }));
    t('円の欄の境目: 9999999999 は通し、その1つ上は断る（負も同じ）', ok({ gross: M }) && !ok({ gross: M + 1 }) && ok({ net: -M }) && !ok({ net: -M - 1 }) && ok({ taxable: M }) && !ok({ transfer: M + 1 }));
    t('行の金額の境目: 9999999999 は通し、その1つ上は断る（小数は通す）', ok({ payments: [{ name: 'a', amount: M }] }) && !ok({ payments: [{ name: 'a', amount: M + 1 }] }) && ok({ payments: [{ name: 'a', amount: -M }] }) && !ok({ payments: [{ name: 'a', amount: -M - 1 }] }) && ok({ payments: [{ name: 'a', amount: 0.5 }] }));
    t('行の時間の境目: 9999999999 は通し、その1つ上は断る', ok({ attendances: [{ name: 'a', amount: 1, time: M }] }) && !ok({ attendances: [{ name: 'a', amount: 1, time: M + 1 }] }));
    t('行の名前は空でもよく（DB と同じ）、無ければ断る', ok({ payments: [{ name: '', amount: 1 }] }) && !ok({ payments: [{ amount: 1 }] }));
    const s1 = T.normSlip(1, slip({ overtime: [{ name: '残業', amount: 1, time: 1, code: 12 }], emp_num: null }));
    t('整数の code・null の番号は文字で持つ（描ける形）', s1.overtime[0].code === '12' && s1.emp_num === '');
  }

  console.log('\n— 9. 断りの at・送る行・並び —');
  {
    const a = T.atPos({ at: [0, 3, -1, 1.5, 'x', 99] }, (i) => (i < 50 ? 50 + i : -1));
    t('at は「束の始まり＋at＋1」件目（形の違う値と束の外は捨てる）', JSON.stringify(a.list) === '[51,54]' && a.n === 2, a);
    const many = T.atPos({ at: Array.from({ length: 30 }, (_, i) => i) }, (i) => i);
    t('at は最初の20件まで出し、数は全部数える', many.list.length === 20 && many.list[19] === 20 && many.n === 30);
    t('at が無い・配列でない答えは空', T.atPos({ error: 'toobig' }, (i) => i).list.length === 0 && T.atPos({ at: 'x' }, (i) => i).list.length === 0);
    const rr = [row('salary', '2025-01-24', 1), row('salary', '2025-01-24', 2), row('salary', '2025-01-24', 3)];
    const nr = T.newRows(rr, { 'salary|2025-01-24|1': 'same', 'salary|2025-01-24|2': 'new' });
    t('送る行は dry で new の行だけ（答えの無い行も送らない）・ファイルの位置を持つ', nr.length === 1 && nr[0].row.emp_id === 2 && nr[0].at === 1);
    const ord = T.normRows({ rows: [{ emp_id: 1, data: slip({ emp_num: 'A10' }) }, { emp_id: 2, data: slip({ emp_num: 'A2' }) }, { emp_id: 3, data: slip({ emp_num: '100' }) }, { emp_id: 4, data: slip({ emp_num: '9' }) }, { emp_id: 5, data: slip({ emp_num: null }) }] });
    t('従業員番号は中の数を数として並べる（9 → 100・A2 → A10・番号なしは後ろ）', ord.map((r) => r.emp_num || '-').join(',') === '9,100,A2,A10,-', ord.map((r) => r.emp_num));
  }

  console.log('\n— 10. 取り込みの世代と守り（1つずつ外すと落ちる） —');
  /* 取り込みを dry の手前まで進める */
  async function startImport(n, stFn) {
    A.reset(); const c = mkCtx(); A.html(c); await tick(); c.pend[0].res({ ok: true, months: [] }); await tick();
    const rs = []; for (let i = 1; i <= n; i++) rs.push(row('salary', '2025-01-24', i));
    const tx = JSON.stringify({ v: 1, rows: rs });
    A.onChange(c, { id: 'fz-file', files: [{ name: 'f.json', size: tx.length, text: () => Promise.resolve(tx) }], value: 'x' }); await tick(); await tick();
    if (stFn) { while (T.state().imp && T.state().imp.checking) { const q = c.pend[c.pend.length - 1]; q.res(ans(q, stFn)); await tick(); await tick(); } }
    return c;
  }
  const puts = (c, dry) => c.calls.filter((x) => x.name === 'payroll_freee_slips_put' && x.args.p_dry === dry).length;
  {
    let c = await startImport(120);
    A.reset(); let q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    t('dry: 答えを待つ間に reset したら、次の束を送らない', puts(c, true) === 1 && T.state().imp === null);
    c = await startImport(120);
    const imOld = T.state().imp; T.state().imp = Object.assign({}, imOld);   /* 世代は同じで取り込みだけ別の物に替わった */
    q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    t('dry: 取り込みが別の物に替わったら、次の束を送らない', puts(c, true) === 1 && !T.state().imp.dry);
    c = await startImport(120);
    const first = c.pend[c.pend.length - 1];
    const tx2 = JSON.stringify({ v: 1, rows: [row('bonus', '2025-07-10', 1)] });
    let rd2; A.onChange(c, { id: 'fz-file', files: [{ name: 'second.json', size: tx2.length, text: () => new Promise((r) => { rd2 = r; }) }], value: 'x' }); await tick();
    first.res(ans(first, () => 'new')); await tick(); await tick();
    t('ファイルを続けて選ぶと、先のファイルの dry の答えで後のファイルを上書きしない', T.state().imp.name === 'second.json' && T.state().imp.reading === true && puts(c, true) === 1);
    rd2(tx2); await tick(); await tick();
    t('後のファイルが読み終わると、後のファイルだけを確かめる', T.state().imp.name === 'second.json' && T.state().imp.rows.length === 1 && c.calls[c.calls.length - 1].args.p_rows[0].kind === 'bonus');
  }
  {
    A.reset(); const c = mkCtx(); A.html(c); await tick(); c.pend[0].res({ ok: true, months: [] }); await tick();
    let r1, r2; const tx1 = JSON.stringify({ v: 1, rows: [row('salary', '2025-01-24', 1)] }), tx2 = JSON.stringify({ v: 1, rows: [row('bonus', '2025-07-10', 2)] });
    A.onChange(c, { id: 'fz-file', files: [{ name: 'one.json', size: tx1.length, text: () => new Promise((r) => { r1 = r; }) }], value: 'x' }); await tick();
    A.onChange(c, { id: 'fz-file', files: [{ name: 'two.json', size: tx2.length, text: () => new Promise((r) => { r2 = r; }) }], value: 'x' }); await tick();
    r2(tx2); await tick(); await tick(); r1(tx1); await tick(); await tick();
    t('ファイルを続けて選ぶと、先のファイルの読み終わりで後のファイルを上書きしない', T.state().imp.name === 'two.json' && puts(c, true) === 1 && c.calls[c.calls.length - 1].args.p_rows[0].emp_id === 2);
  }
  {
    const st2 = (r) => (r.emp_id <= 10 ? 'same' : 'new');
    let c = await startImport(120, st2);
    A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
    A.reset(); let q = c.pend[c.pend.length - 1]; q.res({ ok: true, n_new: 50, n_same: 0, n_diff: 0 }); await tick(); await tick();
    t('送る: 答えを待つ間に reset したら、次の束を送らない', puts(c, false) === 1 && T.state().imp === null);
    t('送っている途中に捨てたら、印だけ残す（明細は捨てる）', T.cutMid() === true && T.state().rows === null);
    A.html(c); await tick(); c.pend[c.pend.length - 1].res({ ok: true, months: [] }); await tick();
    let out = A.html(c);
    t('開け直すと「取り込みの途中で止まりました。同じファイルを選ぶと続きから確かめ直します」を出す', out.indexOf('取り込みの途中で止まりました。同じファイルを選ぶと続きから確かめ直します。') > 0);
    A.onClick(c, 'fz-cut-ok', {});
    t('知らせは「わかった」で消え、もう出さない', T.cutMid() === false && A.html(c).indexOf('取り込みの途中で止まりました') < 0);
    t('部品の印は端末に残さない（メモリの変数だけ）', /var cutMid = false;/.test(SRC) && !/localStorage|sessionStorage/.test(SRC));
    c = await startImport(120, st2);
    A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
    const imNow = T.state().imp; T.state().imp = Object.assign({}, imNow, { sending: null });
    q = c.pend[c.pend.length - 1]; q.res({ ok: true, n_new: 50, n_same: 0, n_diff: 0 }); await tick(); await tick();
    t('送る: 取り込みが別の物に替わったら、次の束を送らない', puts(c, false) === 1);
    c = await startImport(120, st2);
    A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
    q = c.pend[c.pend.length - 1];
    t('送るのは new の 110 件だけ（すでにある 10 件は送らない）', T.state().imp.sending.total === 110 && q.args.p_rows[0].emp_id === 11);
    q.res({ ok: true, n_new: 50, n_same: 0, n_diff: 0 }); await tick(); await tick();
    q = c.pend[c.pend.length - 1];
    q.res({ ok: false, error: 'badshape', at: [0, 2] }); await tick(); await tick();
    const se2 = T.state().imp.sendErr;
    t('送る束が badshape で断られたら、at をファイルの n 件目に直す（2束目の 0 と 2 → 61・63 件目）', se2 && se2.unsure === false && JSON.stringify(se2.at.list) === '[61,63]', se2);
    out = A.html(c);
    t('断られた文: 件数・残り・断られた行・選び直せば確かめ直す', out.indexOf('110 件のうち 50 件（新しく入った 50 件）。残り 60 件は送っていません。') > 0 && out.indexOf('ファイルの 61・63 件目') > 0 && out.indexOf('同じファイルを選ぶと確かめ直します') > 0);
    c = await startImport(60);
    q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    q = c.pend[c.pend.length - 1]; q.res({ ok: false, error: 'dupkey', at: [1, 4] }); await tick();
    out = A.html(c);
    t('dry の2束目が dupkey で断られたら、ファイルの 52・55 件目と出す', JSON.stringify(T.state().imp.dryAt.list) === '[52,55]' && out.indexOf('ファイルの 52・55 件目') > 0);
  }
  {
    /* 世代だけが変わった時（取り込みの物は同じまま）にも止まること。reset は取り込みも替えるので、世代の判定だけを確かめるため gen・fseq を直接進める */
    let c = await startImport(120);
    T.state().gen++; let q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    t('dry: 世代が変わったら（取り込みが同じでも）次の束を送らない', puts(c, true) === 1 && !T.state().imp.dry);
    c = await startImport(120);
    T.state().fseq++; q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    t('dry: 後からファイルが選ばれたら（取り込みが同じでも）次の束を送らない', puts(c, true) === 1 && !T.state().imp.dry);
    c = await startImport(120, (r) => (r.emp_id <= 10 ? 'same' : 'new'));
    A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
    T.state().gen++; q = c.pend[c.pend.length - 1]; q.res({ ok: true, n_new: 50, n_same: 0, n_diff: 0 }); await tick(); await tick();
    t('送る: 世代が変わったら（取り込みが同じでも）次の束を送らない', puts(c, false) === 1 && T.state().imp.sending && T.state().imp.sending.done === 0);
    A.reset(); c = mkCtx(); A.html(c); await tick(); c.pend[0].res({ ok: true, months: [] }); await tick();
    const tx = JSON.stringify({ v: 1, rows: [row('salary', '2025-01-24', 1)] });
    let rd; A.onChange(c, { id: 'fz-file', files: [{ name: 'g.json', size: tx.length, text: () => new Promise((r) => { rd = r; }) }], value: 'x' }); await tick();
    T.state().gen++; rd(tx); await tick(); await tick();
    t('ファイルを読み終える前に世代が変わったら、読み終えても確かめない', puts(c, true) === 0 && T.state().imp.reading === true);
  }
  {
    /* 送り終えた後の読み直し: 前の一覧と表を残し、人で見ているなら閉じない */
    A.reset(); const c = mkCtx(); A.html(c); await tick();
    c.pend[0].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 1, gross: 1, unfixed: 0 }] }); await tick();
    A.onClick(c, 'fz-pick', { getAttribute: (k) => ({ 'data-kind': 'salary', 'data-pd': '2025-01-24' })[k] }); await tick();
    c.pend[1].res({ ok: true, rows: [{ emp_id: 1, data: slip() }] }); await tick();
    A.onClick(c, 'fz-person', { getAttribute: () => '1' }); await tick();
    c.pend[2].res({ ok: true, rows: [] }); await tick();
    const tx = JSON.stringify({ v: 1, rows: [row('salary', '2025-02-25', 5)] });
    A.onChange(c, { id: 'fz-file', files: [{ name: 'f.json', size: tx.length, text: () => Promise.resolve(tx) }], value: 'x' }); await tick(); await tick();
    let q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
    q = c.pend[c.pend.length - 1]; q.res({ ok: true, n_new: 1, n_same: 0, n_diff: 0 }); await tick(); await tick();
    t('送り終えた後の読み直しの間も、前の月の一覧を残し、人で見ている画面を閉じない', T.state().months && T.state().months.length === 1 && T.state().person && T.state().person.emp_id === 1 && T.state().imp.sent);
    t('人で見ている間は、回の明細を読み直さない（一覧だけ読む）', c.calls[c.calls.length - 1].name === 'payroll_freee_slips_months');
    c.pend[c.pend.length - 1].res({ ok: false, error: 'x' }); await tick();
    t('読み直しが失敗しても前の一覧のまま', T.state().months.length === 1 && !T.state().mErr);
    A.onClick(c, 'fz-back', {});
    A.onChange(c, { id: 'fz-file', files: [{ name: 'f.json', size: tx.length, text: () => Promise.resolve(tx) }], value: 'x' }); await tick(); await tick();
    q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
    q = c.pend[c.pend.length - 1]; q.res({ ok: true, n_new: 1, n_same: 0, n_diff: 0 }); await tick(); await tick();
    t('回を見ている時は、表を残したまま回の明細を読み直す', T.state().rows && T.state().rows.length === 1 && !T.state().rLoading && c.calls.slice(-2).map((x) => x.name).sort().join() === 'payroll_freee_slips_get,payroll_freee_slips_months');
  }

  console.log('\n— 11. 画面（payroll.js）の守りを動かして確かめる —');
  {
    /* payroll.js の文をそのまま取り出し、変数を差し替えて動かす（守りを1つ外すと落ちる） */
    const line = (key) => { const i = J.indexOf(key); if (i < 0) return ''; const e = J.indexOf('\n', i); return J.slice(i, e).replace(/\/\*[^]*?\*\/\s*$/, '').replace(/^else /, ''); };
    const clickSrc = line("else if (/^fz-/.test(a))");
    const changeSrc = line("else if (id === 'fz-year' || id === 'fz-file')");
    const ctxSrc = fnBody(J, 'fzCtx', 'function yeCtx');
    t('（前提）取り出せた', clickSrc.length > 40 && changeSrc.length > 40 && /function fzCtx/.test(ctxSrc), [clickSrc.slice(0, 60), changeSrc.slice(0, 60)]);
    function runClick(env) {
      let hit = 0; const E = Object.assign({ a: 'fz-pick', b: {}, view: 'app', masked: false, tab: 'freee' }, env);
      new Function('a', 'b', 'FZ', 'view', 'masked', 'tab', 'fzCtx', clickSrc)(E.a, E.b, () => ({ onClick: () => { hit++; } }), E.view, E.masked, E.tab, () => ({}));
      return hit;
    }
    t('fz- のクリック: 開いた画面・隠していない・過去の明細のタブの時だけ部品へ渡す', runClick({}) === 1);
    t('fz- のクリック: 鍵・覆いの画面（view が app でない）では渡さない', runClick({ view: 'pin' }) === 0 && runClick({ view: 'gate' }) === 0);
    t('fz- のクリック: 金額を隠している間は渡さない', runClick({ masked: true }) === 0);
    t('fz- のクリック: ほかのタブでは渡さない', runClick({ tab: 'run' }) === 0 && runClick({ tab: 'settings' }) === 0);
    function runChange(env) {
      let hit = 0; const E = Object.assign({ id: 'fz-year', view: 'app', masked: false, tab: 'freee', admin: true }, env);
      const tgt = { id: E.id, value: 'x' };
      new Function('id', 'e', 'FZ', 'view', 'masked', 'tab', 'fzCtx', 'isAcctAdmin', changeSrc)(E.id, { target: tgt }, () => ({ onChange: () => { hit++; } }), E.view, E.masked, E.tab, () => ({}), () => E.admin);
      return { hit, cleared: tgt.value === '' };
    }
    t('change: 開いた画面・隠していない・過去の明細のタブの時だけ部品へ渡す', runChange({}).hit === 1 && runChange({ id: 'fz-file' }).hit === 1);
    t('change: 鍵・覆いの画面（view が app でない）では渡さない', runChange({ view: 'pin' }).hit === 0 && runChange({ id: 'fz-file', view: 'gate' }).hit === 0);
    t('change: 金額を隠している間は渡さない', runChange({ masked: true }).hit === 0 && runChange({ id: 'fz-file', masked: true }).hit === 0);
    t('change: ほかのタブでは渡さない', runChange({ tab: 'run' }).hit === 0);
    t('change: ファイルはアカウントの管理者でなければ渡さず、欄を空にする', runChange({ id: 'fz-file', admin: false }).hit === 0 && runChange({ id: 'fz-file', admin: false }).cleared === true);
    /* fzCtx の paint は freee のタブの時だけ描く（送っている途中にほかのタブへ移っても、そのタブの欄を描き直さない） */
    const env = { tab: 'freee', view: 'app', masked: false, n: 0 };
    const mk = new Function('E', 'with (E) { ' + ctxSrc + '; return fzCtx; }');
    const E2 = new Proxy(env, { has: (o, k) => k in o || ['rpc', 'esc', 'yen', 'paint', 'toast', 'note', 'fail', 'isAcctAdmin', 'fileSlot'].indexOf(k) >= 0,
      get: (o, k) => (k === 'paint' ? () => { o.n++; } : k in o ? o[k] : k === Symbol.unscopables ? undefined : () => {}) });
    const fctx = mk(E2)();
    fctx.paint(); const n1 = env.n;
    env.tab = 'settings'; fctx.paint(); env.tab = 'run'; fctx.paint(); env.tab = 'bonus'; fctx.paint();
    t('部品の描き直しは過去の明細のタブの時だけ（設定・今月の給与・賞与のタブでは描かない）', n1 === 1 && env.n === 1, env.n);
    env.tab = 'freee'; t('部品の live は 開いた画面・隠していない・freee のタブ', fctx.live() === true && (env.masked = true, fctx.live() === false) && (env.masked = false, env.view = 'pin', fctx.live() === false));
    t('送っている途中に離れる時は確かめる（前からの行はそのまま・別の行で足す）', /window\.addEventListener\('beforeunload', function \(e\) \{ if \(!leaving && \(isDirty\(\) \|\| bonusDirty\(\)\)\) \{ e\.preventDefault\(\); e\.returnValue = ''; \} \}\);/.test(J) && /if \(!leaving && FZ\(\) && FZ\(\)\.busy\(\)\) \{ e\.preventDefault\(\); e\.returnValue = ''; \}/.test(J));
  }

  console.log('\n— 12. 見せ方（狭い幅のカード・合計・未確定の文・賞与の札・空の文・—） —');
  {
    A.reset(); const c = mkCtx(); A.html(c); await tick();
    c.pend[0].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 1, gross: 1, unfixed: 1 }] }); await tick();
    A.onClick(c, 'fz-pick', { getAttribute: (k) => ({ 'data-kind': 'salary', 'data-pd': '2025-01-24' })[k] }); await tick();
    const d0 = slip({ fixed: false }); delete d0.taxable; delete d0.transfer;
    c.pend[1].res({ ok: true, rows: [{ emp_id: 1, data: d0 }, { emp_id: 2, data: slip({ name: '見本 二', emp_num: 'X002' }) }] }); await tick();
    A.onClick(c, 'fz-open', { getAttribute: () => '1' });
    let out = A.html(c);
    t('部品の外枠は .fz（CSS をこのタブだけに効かせる）', out.indexOf('<div class="fz">') === 0);
    t('未確定の文は札を混ぜない「freee で確定前の明細が n 人分あります。実際に払った記録です。」', out.indexOf('<p class="help">freee で確定前の明細が 1 人分あります。実際に払った記録です。</p>') > 0);
    t('合計は差引支給を主（.fz-main）', /<div class="fz-main">差引支給<b>/.test(out));
    t('表は狭い幅でカードに組み替える印と、カードの見出しの data-l を持つ', /<table class="fz-cards fz-slips">/.test(out) && /class="num fz-net" data-l="差引支給"/.test(out) && /class="num fz-g" data-l="総支給"/.test(out) && /class="nm fz-op"/.test(out));
    t('課税の支給・振込が無い明細は「—」（0 円と出さない）', out.indexOf('課税の支給 —・振込 —') > 0 && out.indexOf('課税の支給 0 円') < 0);
    A.onClick(c, 'fz-person', { getAttribute: () => '2' }); await tick();
    c.pend[2].res({ ok: true, rows: [{ kind: 'bonus', pay_date: '2025-07-10', name: '見本 二', emp_num: 'X002', fixed: true, gross: 1, deduct: 0, net: 1 }, { kind: 'salary', pay_date: '2025-01-24', name: '見本 二', emp_num: 'X002', fixed: true, gross: 1, deduct: 0, net: 1 }] }); await tick();
    out = A.html(c);
    t('人で見るの賞与の行に「賞与」の札（給与の行には付けない）', (out.match(/<span class="tag">賞与<\/span>/g) || []).length === 1 && /fz-per/.test(out));
    A.reset(); const c2 = mkCtx(); A.html(c2); await tick(); c2.pend[0].res({ ok: true, months: [] }); await tick();
    t('記録が無い時、アカウントの管理者には「下のファイルから取り込めます。」を添える', A.html(c2).indexOf('過去の明細はまだありません。下のファイルから取り込めます。') > 0);
    A.reset(); const c3 = mkCtx({ isAcctAdmin: () => false }); A.html(c3); await tick(); c3.pend[0].res({ ok: true, months: [] }); await tick();
    t('管理者でない人には添えない', A.html(c3).indexOf('下のファイルから') < 0);
    t('このタブでは月分の並び・帯・前後の月分を隠し、読み直す・鍵をかけるは残す（CSS）', /#p-app\.fz-on > \.bar > \.su-mnav,#p-app\.fz-on > \.bar > #p-period,#p-app\.fz-on > \.bar > \.sul-months\{display:none\}/.test(H) && !/fz-on[^{]*su-mact/.test(H) && /\$\('p-app'\)\.classList\.toggle\('fz-on', tab === 'freee' \|\| tab === 'forms'\)/.test(J));
    t('狭い幅のカードの CSS は 899px 以下・.fz の中だけ・開くは44px', /@media screen and \(max-width:899px\)\{\n  \.fz \.split\{grid-template-columns:1fr\}/.test(H) && /\.fz-op \.btn\{min-height:44px/.test(H));
  }

  console.log('\n— 13. 送信が途中で止まった事実を reset の後まで残す・行の小数・戻る時の読み直し（反証の2巡目） —');
  {
    /* 1束目は入り、2束目で止まる。mode: '42501'（権限で断られ、鍵の画面の確かめの後で reset）／'net'（通信の失敗の後、15分で reset） */
    async function midStop(mode) {
      A.reset();
      const c = mkCtx({ fail: () => { setTimeout(() => A.reset(), 5); } });
      A.html(c); await tick(); c.pend[0].res({ ok: true, months: [] }); await tick();
      const rs = []; for (let i = 1; i <= 60; i++) rs.push(row('salary', '2025-01-24', i));
      const tx = JSON.stringify({ v: 1, rows: rs });
      A.onChange(c, { id: 'fz-file', files: [{ name: 'm.json', size: tx.length, text: () => Promise.resolve(tx) }], value: 'x' }); await tick(); await tick();
      while (T.state().imp && T.state().imp.checking) { const q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick(); }
      A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
      c.pend[c.pend.length - 1].res({ ok: true, n_new: 50, n_same: 0, n_diff: 0 }); await tick(); await tick();
      const q = c.pend[c.pend.length - 1];
      if (mode === '42501') q.rej({ code: '42501', message: 'permission denied' }); else q.rej(new Error('Failed to fetch'));
      await tick(); await tick();
      const stopped = !!(T.state().imp && T.state().imp.sendErr && !T.state().imp.sending);
      const before = A.html(c);
      if (mode !== '42501') A.reset();
      await new Promise((r) => setTimeout(r, 20));
      return { stopped, c, before };
    }
    let r = await midStop('42501');
    t('（前提）権限で断られて止まった後、鍵の画面で捨てた', r.stopped && T.state().imp === null);
    t('道1: 権限で断られて止まった後に捨てても、途中で止まった印は残る', T.cutMid() === true);
    A.html(r.c); await tick(); r.c.pend[r.c.pend.length - 1].res({ ok: true, months: [] }); await tick();
    t('道1: 開け直すと「取り込みの途中で止まりました」を出す', A.html(r.c).indexOf('取り込みの途中で止まりました。同じファイルを選ぶと続きから確かめ直します。') > 0);
    r = await midStop('net');
    t('道2: 通信の失敗で止まった知らせを読まないまま15分で捨てても、印は残る', r.stopped && T.state().imp === null && T.cutMid() === true);
    A.html(r.c); await tick(); r.c.pend[r.c.pend.length - 1].res({ ok: true, months: [] }); await tick();
    t('道2: 開け直すと知らせを出す', A.html(r.c).indexOf('取り込みの途中で止まりました') > 0);
    A.reset();
    t('「わかった」を押すまでは、何度捨てても残る', T.cutMid() === true);
    A.onClick(r.c, 'fz-cut-ok', {});
    t('「わかった」で消える', T.cutMid() === false);
    r = await midStop('net');
    t('止まった知らせ（途中で止めました）が出ている間は、もう1つの知らせを重ねない', r.before.indexOf('途中で止めました') > 0 && r.before.indexOf('取り込みの途中で止まりました') < 0);
    A.reset(); const c2 = mkCtx(); A.html(c2); await tick(); c2.pend[0].res({ ok: true, months: [] }); await tick();
    const tx = JSON.stringify({ v: 1, rows: [row('salary', '2025-01-24', 1)] });
    A.onChange(c2, { id: 'fz-file', files: [{ name: 'n.json', size: tx.length, text: () => Promise.resolve(tx) }], value: 'x' }); await tick();
    t('次のファイルを選ぶと消える', T.cutMid() === false);
    t('印は真偽だけ（氏名・件数を持たない）', typeof T.cutMid() === 'boolean' && /var cutMid = false;/.test(SRC));
  }
  {
    const c = mkCtx(); const s1 = T.normSlip(1, slip({ employer: [{ name: '労災保険料（会社）', amount: 1234.5 }, { name: '子ども・子育て拠出金', amount: 1200 }, { name: '雇用保険料（会社）', amount: -0.25 }] }));
    A.reset(); A.html(c); await tick();
    c.pend[0].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 1, gross: 1, unfixed: 0 }] }); await tick();
    A.onClick(c, 'fz-pick', { getAttribute: (k) => ({ 'data-kind': 'salary', 'data-pd': '2025-01-24' })[k] }); await tick();
    c.pend[1].res({ ok: true, rows: [{ emp_id: 1, data: slip({ gross: 250000, employer: s1.employer }) }] }); await tick();
    A.onClick(c, 'fz-open', { getAttribute: () => '1' });
    const out = A.html(c);
    t('行の金額に小数がある時は小数のまま（桁区切りつき・末尾の0なし）', out.indexOf('>1,234.5</td>') > 0 && out.indexOf('>1,200</td>') > 0 && out.indexOf('>−0.25</td>') > 0 && out.indexOf('1,235') < 0);
    t('合計の欄は整数のまま', out.indexOf('250,000') > 0);
  }
  {
    /* 送り終えた時に人で見ていたら、戻る時に回を読み直す */
    A.reset(); const c = mkCtx(); A.html(c); await tick();
    c.pend[0].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 1, gross: 1, unfixed: 0 }] }); await tick();
    A.onClick(c, 'fz-pick', { getAttribute: (k) => ({ 'data-kind': 'salary', 'data-pd': '2025-01-24' })[k] }); await tick();
    c.pend[1].res({ ok: true, rows: [{ emp_id: 1, data: slip() }] }); await tick();
    A.onClick(c, 'fz-person', { getAttribute: () => '1' }); await tick(); c.pend[2].res({ ok: true, rows: [] }); await tick();
    const tx = JSON.stringify({ v: 1, rows: [row('salary', '2025-01-24', 5)] });
    A.onChange(c, { id: 'fz-file', files: [{ name: 'f.json', size: tx.length, text: () => Promise.resolve(tx) }], value: 'x' }); await tick(); await tick();
    let q = c.pend[c.pend.length - 1]; q.res(ans(q, () => 'new')); await tick(); await tick();
    A.onClick(c, 'fz-imp-go', {}); await tick(); await tick();
    c.pend[c.pend.length - 1].res({ ok: true, n_new: 1, n_same: 0, n_diff: 0 }); await tick(); await tick();
    c.pend[c.pend.length - 1].res({ ok: true, months: [{ kind: 'salary', pay_date: '2025-01-24', n: 2, gross: 2, unfixed: 0 }] }); await tick();
    const n0 = c.calls.length;
    A.onClick(c, 'fz-back', {}); await tick();
    t('送り終えた後に「← 回の一覧へ戻る」を押すと、回の明細を読み直す', c.calls.length === n0 + 1 && c.calls[n0].name === 'payroll_freee_slips_get' && T.state().rows && T.state().rows.length === 1);
    c.pend[c.pend.length - 1].res({ ok: true, rows: [{ emp_id: 1, data: slip() }, { emp_id: 5, data: slip({ name: '見本 五', emp_num: 'X005' }) }] }); await tick();
    t('読み直した回の表に新しく入った人が出る', T.state().rows.length === 2);
    A.onClick(c, 'fz-person', { getAttribute: () => '1' }); await tick(); c.pend[c.pend.length - 1].res({ ok: true, rows: [] }); await tick();
    const n1 = c.calls.length; A.onClick(c, 'fz-back', {}); await tick();
    t('送っていない時の「戻る」は読み直さない', c.calls.length === n1);
  }

  console.log('\n— 6. タブのホワイトリスト・端末に残さない —');
  t('TABS に freee（年末調整の後・設定の前）', /var TABS = \['run', 'slip', 'export', 'bonus', 'profile', 'yearend', 'santei', 'freee', 'forms', 'settings'\];/.test(J));
  t('読み戻しと切り替えは今までの決まりのまま（ホワイトリスト・設定は管理者だけ）', /tab = TABS\.indexOf\(t\) >= 0 && \(t !== 'settings' \|\| isAdmin\(\)\) \? t : 'run';/.test(J) && /if \(TABS\.indexOf\(t\) < 0 \|\| \(t === 'settings' && !isAdmin\(\)\)\) t = 'run';/.test(J));
  const tabs = (H.match(/data-tab="([a-z]+)"/g) || []).map((s) => s.slice(10, -1));
  t('画面のタブのボタンの並びは TABS と同じ', tabs.join() === 'run,slip,export,bonus,profile,yearend,santei,freee,forms,settings', tabs);
  t('部品は端末に何も残さない・console に出さない', !/localStorage|sessionStorage|indexedDB|document\.cookie|console\./.test(SRC));
  t('部品は通信を自分で作らない（ctx.rpc だけ）', !/fetch\(|XMLHttpRequest|SUAuth/.test(SRC));
  t('payroll.html は部品を payroll.js より前に読み、先読みにも同じ版で置く', H.indexOf('<script src="payroll-freee-archive.js?v=2026-12-25"></script>') > 0 && H.indexOf('<script src="payroll-freee-archive.js?v=') < H.indexOf('<script src="payroll.js?v=') && /<link rel="preload" as="script" href="payroll-freee-archive\.js\?v=2026-12-25">/.test(H));
})().catch((e) => { fail++; console.log('  ✗ 動かして確かめる試験が止まった  → ' + (e && e.stack || e)); });

pending.then(() => {
  console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
});
