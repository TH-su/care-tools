/* Excel の部品（su-xlsx.js）の試験（2026-12-25）。ZIP の中身を読み返す。★架空の値だけ */
'use strict';
const X = require('../../su-xlsx.js'), zlib = require('zlib');
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + JSON.stringify(e)); } };
function unzip(u) {
  const b = Buffer.from(u), out = {}, e = b.length - 22; let p = b.readUInt32LE(e + 16), ok = b.readUInt32LE(e) === 0x06054b50, crc = true;
  for (let i = 0; i < b.readUInt16LE(e + 10); i++) { const nl = b.readUInt16LE(p + 28), sz = b.readUInt32LE(p + 24), off = b.readUInt32LE(p + 42), nm = b.slice(p + 46, p + 46 + nl).toString(), s = off + 30 + b.readUInt16LE(off + 26), d = b.slice(s, s + sz);
    if (b.readUInt32LE(p) !== 0x02014b50 || b.readUInt32LE(off) !== 0x04034b50) ok = false; if (zlib.crc32 && zlib.crc32(d) !== b.readUInt32LE(p + 16)) crc = false; out[nm] = d.toString(); p += 46 + nl; }
  return { out, ok, crc };
}
const z = unzip(X.build([{ name: 'A001 見本/甲', cols: [10, 20], rows: [[{ v: '題', s: 't' }], ['=1+1', 12.5, null, { v: '<&"', s: 'h' }, { v: null, s: 'b' }]] }, { name: 'A001 見本/甲', rows: [] }, { name: 'あ'.repeat(40), rows: [[NaN, '\u0001x']] }]));
t('ZIP の形と確かめの数（CRC）が合う', z.ok && z.crc && Object.keys(z.out).length === 8, Object.keys(z.out));
const w = z.out['xl/workbook.xml'], s1 = z.out['xl/worksheets/sheet1.xml'];
t('シートの名前: 使えない記号を直す・重ならない・31字まで', w.includes('name="A001 見本 甲"') && w.includes('name="A001 見本 甲(2)"') && w.includes('name="' + 'あ'.repeat(31) + '"'), w);
t('= で始まる値は文字（式にしない）・数は数', s1.includes('t="inlineStr"><is><t xml:space="preserve">=1+1</t>') && s1.includes('<c r="B2"><v>12.5</v></c>') && !s1.includes('<f>'));
t('記号のエスケープ・空のセルは枠だけ', s1.includes('&lt;&amp;&quot;') && s1.includes('<c r="E2" s="2"/>') && !s1.includes('r="C2"'));
t('数でない値・制御文字を入れない', !z.out['xl/worksheets/sheet3.xml'].includes('NaN') && !/\u0001/.test(z.out['xl/worksheets/sheet3.xml']));
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
