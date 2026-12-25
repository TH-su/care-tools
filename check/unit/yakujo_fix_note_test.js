/* 薬情の取り込みで直した行の数を共通 DB へ送る形（yakujo-calc.js の docFormat・fixNoteOf・fixMonthLines・2026-12-08 本人指示）の試験
   実行: node check/unit/yakujo_fix_note_test.js
   架空データのみ。守りたいこと:
     1. 送る形は決まった符号と数だけ（氏名・番号・薬名・行の文字が入らない）
     2. 様式の印は読み方の道筋（見出しの枠・行ごと・まとめた用法・手で入れた行）と量の見出しから決まる
     3. 直し方の種類は依頼の4つ（薬名・量・用法・その他）に読み替え、日数は「読めなかった行」で数える
     4. 共通 DB が断る形（直した数が行の数を超える・番号が uuid でない）は作らない
     5. 端末の記録（metricOf）は変えない
     6. 月の一覧は直しの多い順で、目安を超えた様式×種類を「規則を足す候補」に出す */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const Y = require(process.env.YAKUJO_CALC || path.join(ROOT, 'yakujo-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const L = (tx, x, y, w) => ({ t: tx, x, y, w: w || 0.3, h: 0.02, c: 1 });
const doc = (pages) => Y.parseResult({ kind: 'yakujo-yomitori', v: 1, createdAt: '2026-12-01T10:00:00+09:00',
  docs: [{ no: 1, file: '架空.jpg', type: 'photo', error: '', pages: pages.map((ls, i) => ({ no: i + 1, w: 1000, h: 1400, img: '', lines: ls, codes: { qr: 0, other: 0 } })) }], skipped: [] }).docs[0];
const DOC = '0a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';

console.log('\n— 1. 様式の印（docFormat）—');
{
  const d = doc([[
    L('お薬の名前', 0.1, 0.10), L('1日量', 0.5, 0.10), L('用法', 0.6, 0.10),
    L('架空錠A5mg「見本」', 0.1, 0.15), L('2錠', 0.5, 0.15), L('1日2回朝夕食後 14日分', 0.6, 0.15),
    L('架空カプセルB', 0.1, 0.20), L('1カプセル', 0.5, 0.20), L('1日1回就寝前', 0.6, 0.20),
  ]]);
  const prs = Y.parseRows(d);
  const f = Y.docFormat(prs, d, false);
  t('行ごとの書式・1日量の見出し → row-day', f.code === 'row-day', f);
  t('日数を読めなかった行を数える（2行のうち1行）', f.noDays === 1, f);
  const d2 = doc([[
    L('Rp1 1日1回 朝食後 14日分', 0.1, 0.10, 0.6),
    L('架空錠D10mg', 0.1, 0.13), L('1錠', 0.6, 0.13),
    L('架空錠E2mg', 0.1, 0.16), L('2錠', 0.6, 0.16),
  ]]);
  const f2 = Y.docFormat(Y.parseRows(d2, {}), d2, false);
  t('用法をまとめて書く書式・見出しなし → grp-none', f2.code === 'grp-none', f2);
  t('見出しの枠で読んだ行 → box', Y.docFormat([{ labeled: true, use: { days: 14 } }], { pages: [] }, false).code === 'box');
  t('手で入れた行 → typed・日数は数えない', JSON.stringify(Y.docFormat([{ use: { days: 0 } }], null, true)) === '{"code":"typed","noDays":0}');
  const d3 = doc([[
    L('お薬の名前', 0.1, 0.10), L('1回量', 0.5, 0.10), L('用法', 0.6, 0.10),
    L('架空錠F5mg', 0.1, 0.15), L('1錠', 0.5, 0.15), L('1日1回朝食後 14日分', 0.6, 0.15),
    L('架空錠G100mg', 0.1, 0.20), L('1錠', 0.5, 0.20), L('疼痛時 10回分', 0.6, 0.20),
    L('架空テープH', 0.1, 0.25), L('1枚', 0.5, 0.25), L('1日1回 貼付', 0.6, 0.25),
  ]]);
  const f3 = Y.docFormat(Y.parseRows(d3), d3, false);
  t('頓服（N回分）と外用は日数を読めなかった行に数えない（反証レビュー 指摘1）', f3.code === 'row-dose' && f3.noDays === 0, f3);
  t('use の無い行・頓服の印の行も数えない', Y.docFormat([{ use: null }, { use: { days: 0, prn: true } }, { use: { days: 0, extra: ['5回分'] } }, { use: { days: 0 } }], null, false).noDays === 1);
  t('壊れた入力でも止まらない', Y.docFormat(null, null, false).code === 'row-none' && Y.docFormat([null, 1], {}, false).noDays === 0);
}

console.log('\n— 2. 送る形（fixNoteOf）—');
{
  const rows = [
    { kind: 'change', action: 'change', auto: '架空錠A5mg「見本」 1回1錠 朝食後', line: '架空錠A10mg「見本」 1回1錠 朝食後' },       // 薬名
    { kind: 'change', action: 'change', auto: '架空錠B 1回1錠 朝夕食後', line: '架空錠B 1回2錠 朝夕食後' },                         // 量
    { kind: 'add', action: 'add', auto: '架空錠C 1回1錠 朝食後', line: '架空錠C 1回1錠 夕食後' },                                     // 用法
    { kind: 'add', action: 'add', auto: '架空錠D 1回1錠 朝食後', line: '架空錠D 1回1錠 朝食後 粉砕' },                                 // その他
    { kind: 'add', action: 'add', auto: '架空錠E 1回1錠 朝食後', line: '架空錠E 1回1錠 朝食後' },                                     // 直していない
    { kind: 'add', action: 'skip', auto: '架空錠F 1回1錠 朝食後', line: '架空錠F 1回9錠 朝食後' },                                     // 反映に使っていない
    { kind: 'same', action: 'keep', auto: '架空錠G 1回1錠 朝食後', line: '架空錠G 1回1錠 朝食後' },
    { kind: 'left', action: '', auto: '架空錠H', line: '架空錠H' },
  ];
  const n = Y.fixNoteOf({ doc: DOC, fmt: { code: 'row-dose', noDays: 3 }, autoId: '11', pickId: '11', rows });
  t('数を読み替える（薬名・量・用法・その他）',
    n && n.rows === 7 && n.fixed === 4 && n.name === 1 && n.qty === 1 && n.usage === 1 && n.other === 1 && n.unread === 0 && n.no_days === 3 && n.match === true && n.fmt === 'row-dose', n);
  t('★送る鍵は決まった11個だけ',
    Object.keys(n).sort().join() === ['doc', 'fmt', 'match', 'rows', 'fixed', 'name', 'qty', 'usage', 'other', 'unread', 'no_days'].sort().join(), Object.keys(n));
  t('★薬名・行の文字・番号が送る形に入らない', !/架空|朝食|"11"/.test(JSON.stringify(n)), n);
  t('単位だけの直しも量に数える', Y.fixNoteOf({ doc: DOC, fmt: { code: 'box', noDays: 0 }, rows: [{ kind: 'add', action: 'add', auto: '架空散A 1回1g 朝食後', line: '架空散A 1回1包 朝食後' }] }).qty === 1);
  t('振り分けが違えば match は偽', Y.fixNoteOf({ doc: DOC, fmt: { code: 'box', noDays: 0 }, autoId: '11', pickId: '12', rows: [] }).match === false);
  t('日数を読めなかった行は読めた行の数で抑える', Y.fixNoteOf({ doc: DOC, fmt: { code: 'box', noDays: 9 }, rows: rows.slice(0, 2) }).no_days === 2);
  const ty = Y.fixNoteOf({ doc: DOC, fmt: { code: 'row-day', noDays: 5 }, typed: true, rows });
  t('手で入れた行は typed・行を数えない', ty && ty.fmt === 'typed' && ty.rows === 0 && ty.fixed === 0 && ty.no_days === 0, ty);
  t('番号が uuid でない時は作らない', Y.fixNoteOf({ doc: 'abc', fmt: { code: 'box' }, rows }) === null && Y.fixNoteOf({ fmt: { code: 'box' }, rows }) === null);
  t('様式の印が無い・知らない時は作らない', Y.fixNoteOf({ doc: DOC, rows }) === null && Y.fixNoteOf({ doc: DOC, fmt: { code: 'row-x' }, rows }) === null
    && Y.fixNoteOf({ doc: DOC, fmt: { code: 'box 架空薬局' }, rows }) === null);
  const big = Array.from({ length: 600 }, () => ({ kind: 'add', action: 'add', auto: '架空錠A 1回1錠 朝食後', line: '架空錠A 1回1錠 朝食後' }));
  const b = Y.fixNoteOf({ doc: DOC, fmt: { code: 'box', noDays: 600 }, rows: big });
  t('数は 500 で抑える（共通 DB の上限）', b && b.rows === 500 && b.no_days === 500, b && b.rows);
  t('★端末の記録（metricOf）の形は変わらない', Object.keys(Y.metricOf({ rows })).sort().join() === ['at', 'rows', 'match', 'fixed', 'name', 'dose', 'unit', 'time', 'other', 'unread'].sort().join());
}

console.log('\n— 3. 月の一覧（fixMonthLines）—');
{
  const d = { ok: true, month: '2026-12',
    total: { docs: 9, match: 8, rows: 90, fixed: 20, name: 4, qty: 9, usage: 6, other: 1, unread: 3, no_days: 12 },
    fmts: [
      { fmt: 'grp-none', docs: 4, rows: 40, fixed: 14, name: 1, qty: 8, usage: 5, other: 0, unread: 2, no_days: 10 },
      { fmt: 'box', docs: 3, rows: 30, fixed: 4, name: 3, qty: 1, usage: 0, other: 0, unread: 1, no_days: 0 },
      { fmt: 'row-day', docs: 2, rows: 20, fixed: 2, name: 0, qty: 0, usage: 1, other: 1, unread: 0, no_days: 2 },
      { fmt: '<b>', docs: 9, rows: 9, fixed: 9 },
    ] };
  const o = Y.fixMonthLines(d);
  t('合計の1行', o.total[0] === '書類 9 件・読めた行 90 行・人が直した行 20 行・用法を読めなかった行 3 行・日数を読めなかった内服の行 12 行', o.total);
  t('種類は直しの多い順', o.kinds.join('｜') === '1. 量 9 行｜2. 用法 6 行｜3. 薬名 4 行｜4. その他 1 行', o.kinds);
  t('様式ごとの行（知らない符号は出さない）', o.fmts.length === 3 && o.fmts[0] === '用法をまとめて書く書式（量の見出しなし）：書類 4 件・直した行 14/40 行（量 8・用法 5・薬名 1）・日数を読めなかった内服の行 10', o.fmts);
  t('目安（書類3件以上・読めた行の10%以上）を超えた様式×種類だけを候補にする',
    o.rules.map((r) => r.fmt + ':' + r.kind).join() === 'grp-none:量,grp-none:用法,box:薬名', o.rules);
  t('書類が2件の様式は候補にしない', !o.rules.some((r) => r.fmt === 'row-day'));
  t('答えが ok でない・形が違う時は null', Y.fixMonthLines({ ok: false }) === null && Y.fixMonthLines(null) === null && Y.fixMonthLines({ ok: true }) === null);
  const z = Y.fixMonthLines({ ok: true, month: '2026-11', total: { docs: 0 }, fmts: [] });
  t('記録の無い月は0と空', z.total[0].indexOf('書類 0 件') === 0 && !z.kinds.length && !z.rules.length, z);
}

console.log('\n結果: ' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
