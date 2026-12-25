/* check/unit/visit_recon_calc_test.js — 「実績と照合」の純関数（visit-recon-calc.js）の試験。氏名はすべて架空 */
'use strict';
const path = require('path'), zlib = require('zlib'), assert = require('assert');
const V = require(path.join(__dirname, '..', '..', 'visit-recon-calc.js'));
let n = 0;
const t = (name, f) => { f(); n++; console.log('  ✓ ' + name); };
const p = (name, s, e, svc, staff) => ({ name, s, e, svc, staff });
const a = (name, s, e, svc, staff, stop) => ({ name, s, e, svc, staff, stop: !!stop });
const kinds = (r) => r.diffs.map((d) => d.kinds.join('+'));

/* 圧縮した .xlsx（共有の文字列つき）を組む */
function zip(files) {
  const loc = [], cen = []; let off = 0;
  for (const [name, text] of files) {
    const nm = Buffer.from(name), raw = Buffer.from(text), d = zlib.deflateRawSync(raw);
    const h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(8, 4); h.writeUInt32LE(d.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(nm.length, 22);
    loc.push(Buffer.from('PK\x03\x04', 'latin1'), h, nm, d);
    const c = Buffer.alloc(46); c.write('PK\x01\x02', 0, 'latin1'); h.copy(c, 6); c.writeUInt32LE(off, 42); cen.push(c, nm);
    off += 30 + nm.length + d.length;
  }
  const cb = Buffer.concat(cen), e = Buffer.alloc(22); e.write('PK\x05\x06', 0, 'latin1'); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cb.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...loc, cb, e]));
}

(async () => {
  t('同じなら違いは0', () => { const r = V.compare([p('見本 甲', 420, 439, '身体０１', '架空 乙')], [a('見本　甲', 420, 439, '身01･夜Ⅱ', '架空　乙')]); assert.deepStrictEqual([r.same, r.diffs.length, r.unread], [1, 0, 0]); });
  t('時刻・区分・職員の違いを1件にまとめる', () => assert.deepStrictEqual(kinds(V.compare([p('見本甲', 420, 439, '身体０１', '架空乙')], [a('見本甲', 430, 460, '身2Ⅱ', '試験丙')])), ['時刻が違う+区分が違う+職員が違う']));
  t('実績がない・予定にない', () => assert.deepStrictEqual(kinds(V.compare([p('見本甲', 420, 439, '身体０１', '')], [a('見本丁', 420, 439, '身01', '')])).sort(), ['予定にない', '実績がない'].sort()));
  t('止の行は中止', () => assert.deepStrictEqual(kinds(V.compare([p('見本甲', 420, 439, '身体０１', '')], [a('見本甲', 420, 439, '身01', '', 1)])), ['中止']));
  t('止にして新しい時刻で足した時は、時刻の違い1件だけ', () => assert.deepStrictEqual(kinds(V.compare([p('見本甲', 420, 439, '身体０１', '')], [a('見本甲', 420, 439, '身01', '', 1), a('見本甲', 480, 499, '身01', '')])), ['時刻が違う']));
  t('離れた訪問は組にしない', () => assert.strictEqual(V.compare([p('見本甲', 420, 439, '身体０１', '')], [a('見本甲', 420 + V.NEAR + 1, 600, '身01', '')]).diffs.length, 2));
  t('同じ方の続く訪問を取り違えない', () => { const r = V.compare([p('見本甲', 420, 439, '身体０１', ''), p('見本甲', 440, 460, '生活２', '')], [a('見本甲', 440, 460, '生2Ⅱ', ''), a('見本甲', 421, 440, '身01', '')]); assert.deepStrictEqual([r.same, kinds(r)], [1, ['時刻が違う']]); });
  t('読めない区分は比べず数える', () => { const r = V.compare([p('見本甲', 420, 439, 'A2111', '')], [a('見本甲', 420, 439, '訪問独自Ⅱ2', '')]); assert.deepStrictEqual([r.same, r.unread], [1, 1]); });
  t('区分の読み方', () => assert.deepStrictEqual(['身体０１', '身01･深Ⅱ', '身体１生活１', '身1生1Ⅱ', '生活３', '生3Ⅱ', '自費サービス'].map(V.svcKey), ['身01', '身01', '身1生1', '身1生1', '生3', '生3', '']));
  t('氏名の表記のゆれと職員の姓だけ', () => { assert.strictEqual(V.normName('髙見　甲 様'), '高見甲'); assert(V.sameStaff('架空', '架空 乙')); assert(!V.sameStaff('', '架空')); assert(!V.sameStaff('架空乙', '架空丙')); });
  t('時刻の読み方', () => assert.deepStrictEqual(['00:40', '7:05', '７時５分', 0.5, '0.25', '', '99:00'].map(V.toMin), [40, 425, 425, 720, 360, null, null]));
  t('ファイル名の日付', () => assert.deepStrictEqual(['1225.xlsx', '実績1231.xlsx', '2026-12-01_実績.xlsx', '20261101.csv', '1340.xlsx', '実績.xlsx', '0229.xlsx'].map((x) => V.dateOf(x, '2026-12-26')), ['2026-12-25', '2025-12-31', '2026-12-01', '2026-11-01', '', '', '']));
  t('盤面: 置いてある支援だけ・未配置は数える・引数を変えない', () => {
    const d = { staff: [{ id: 's1', name: '架空乙' }], tasks: [{ kind: 'care', staffId: 's1', start: 420, end: 439, residentName: '見本甲', svcCode: '身体０１' }, { kind: 'care', staffId: null, start: 1, end: 9, residentName: '見本甲' }, { kind: 'fac', staffId: 's1', start: 1, end: 9 }] };
    const b = JSON.stringify(d), r = V.planOf(d);
    assert.deepStrictEqual(r, { rows: [p('見本甲', 420, 439, '身体０１', '架空乙')], loose: 1 }); assert.strictEqual(JSON.stringify(d), b); assert.deepStrictEqual(V.planOf(null), { rows: [], loose: 0 });
  });
  const HEAD = ['利用者', '開始', '終了', '訪問時間', '', '', 'ｻｰﾋﾞｽｺｰﾄﾞ', '', '訪問職員', '初', '', '止', '備考'];
  const ROW = ['見本　甲', '23:50', '00:09', '19分', '118529', '', '身01･深Ⅱ', '', '架空　乙', '', '', '1', ''];
  t('表: 見出しで列を探す・日をまたぐ・止', () => { const r = V.readTable([['実績'], HEAD, ROW, ['合計'], ['見本　丁', '', '']]); assert.deepStrictEqual(r.rows, [a('見本　甲', 1430, 1449, '身01･深Ⅱ', '架空　乙', 1)]); assert.strictEqual(r.bad, 2); assert.strictEqual(V.readTable([['a']]).ok, false); });
  t('貼った表と CSV', () => { assert.deepStrictEqual(V.splitText('a\tb\r\nc\t"d\ne"\r\n'), [['a', 'b'], ['c', 'd\ne']]); assert.deepStrictEqual(V.splitText('\uFEFF"a,1",b'), [['a,1', 'b']]); });

  const ss = [...new Set([...HEAD, ...ROW])], cell = (v, c, r) => v === '' ? '' : `<c r="${String.fromCharCode(68 + c)}${r}" t="s"><v>${ss.indexOf(v)}</v></c>`;
  const x = zip([['xl/sharedStrings.xml', '<sst>' + ss.map((s) => `<si><t xml:space="preserve">${s}</t><rPh sb="0" eb="1"><t>ヨミ</t></rPh></si>`).join('') + '</sst>'],
    ['xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1"/><c r="B1"><v>0.5</v></c></row><row r="2">' + HEAD.map((v, i) => cell(v, i, 2)).join('') + '</row><row r="3">' + ROW.map((v, i) => cell(v, i, 3)).join('') + '</row></sheetData></worksheet>']]);
  const sh = await V.readXlsx(x);
  t('圧縮した .xlsx（共有の文字列・ふりがな・空の欄）', () => { assert.strictEqual(sh[0][0][1], 0.5); assert.deepStrictEqual(V.readTable(sh[0]).rows, [a('見本　甲', 1430, 1449, '身01･深Ⅱ', '架空　乙', 1)]); });
  const X = require(path.join(__dirname, '..', '..', 'su-xlsx.js')), B = (X && X.build) || (globalThis.SUXlsx && globalThis.SUXlsx.build);
  if (B) { const s2 = await V.readXlsx(B([{ name: 'x', rows: [HEAD, ROW] }])); t('su-xlsx.js の作る .xlsx も読める', () => assert.strictEqual(V.readTable(s2[0]).rows.length, 1)); }
  for (const [b, m] of [[new Uint8Array([0xD0, 0xCF, 0x11, 0xE0]), 'old'], [new Uint8Array(100), 'zip'], [x.slice(0, x.length - 30), 'zip']]) { let e = ''; try { await V.readXlsx(b); } catch (y) { e = y.message; } t('読めないファイル: ' + m, () => assert.strictEqual(e, m)); }
  console.log(n + ' 件 合格');
})().catch((e) => { console.error(e); process.exit(1); });
