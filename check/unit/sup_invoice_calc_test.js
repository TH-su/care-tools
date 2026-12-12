/* 消耗品管理のご家族向けの請求書（PDF）と渡した控え（2026-12-12 本人指示）。架空データだけ。
   実行: node check/unit/sup_invoice_calc_test.js
   守りたいこと:
     1. 入居者ごとにまとめ、共用（提供先なし）は入れない。合計は金額のある行だけ・金額の無い行・氏名の無い方は作れない理由を返す
     2. 番号・ファイル名は月と利用者Noだけで決まり、氏名を入れない
     3. 割り付けは A4 の中に収まり、行が多い時は改ページする。税率ごとの内訳は最後のページに1回だけ（ページごとに割らない）
     4. 長い品目名は欄の幅で折り返す（金額・数量の欄へはみ出さない）
     5. 渡した控えは、取り消されていない最後の「渡した」が今の控え。壊れた行は捨てる
     6. 記録の前の確かめは DB（統合 0195）と同じ規則
     7. 画面（supplies.html）: 締めた月・古くない・選んだ月と同じ時だけ作る／材料は絞り込みなしの全行／PDF の道に通信・端末の保存が無い／
        blob の URL は戻す／遅れた答えは世代で捨てる／現場の端末では控えを読まない／関数が無い時は控えの欄だけ止める */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const I = require(path.join(ROOT, 'sup-invoice-calc.js'));
const src = fs.readFileSync(path.join(ROOT, 'supplies.html'), 'utf8');
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
function cut(name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つからない: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}
/* 偽の文字幅（全角 1em・半角 0.55em・太字は 1.05 倍） */
function measure(text, size, bold) {
  let w = 0;
  for (const ch of String(text)) w += (/[\x20-\x7e]/.test(ch) ? 0.55 : 1) * size;
  return w * (bold ? 1.05 : 1);
}

console.log('— 1. 入居者ごとにまとめる —');
{
  const rows = [
    { residentId: 'T001', name: '見本 甲', amount: 1100 },
    { residentId: '', name: '共用', amount: 500 },
    { residentId: 'T002', name: '見本 乙', amount: 300 },
    { residentId: 'T001', name: '見本 甲', amount: 220 },
    { residentId: 'T003', name: '', amount: 100 },
    { residentId: 'T002', name: '見本 乙', amount: null }
  ];
  const g = I.group(rows);
  t('共用（提供先なし）は入れない・出てきた順', g.map(x => x.rid).join(',') === 'T001,T002,T003', g);
  t('合計は金額のある行だけ', g[0].total === 1320 && g[1].total === 300, g);
  t('作れる方は理由なし', I.problems(g[0]).length === 0);
  t('金額の無い行がある方は noamount', I.problems(g[1]).indexOf('noamount') >= 0);
  t('氏名の無い方は noname', I.problems(g[2]).indexOf('noname') >= 0);
  t('壊れた入力は空', I.group(null).length === 0 && I.group('x').length === 0 && I.group([null, 1, 'a']).length === 0);
}

console.log('— 2. 番号とファイル名 —');
{
  t('番号は月と利用者No', I.invoiceNo('2026-11', 'T001') === 'S202611-T001');
  t('ファイル名に氏名を入れない', I.fileName('2026-11', 'T001') === '消耗品ご請求書_2026年11月分_T001.pdf');
  t('ファイル名に使えない字は _ にする', I.fileName('2026-11', 'a/b:c') === '消耗品ご請求書_2026年11月分_a_b_c.pdf');
  t('月の形が違えば空', I.invoiceNo('2026-13', 'T1') === '' && I.fileName('x', 'T1') === '');
}

console.log('— 3・4. 割り付け —');
function inv(n, longName) {
  const rows = [];
  for (let k = 0; k < n; k++) rows.push({ date: '2026/11/' + String(1 + (k % 28)).padStart(2, '0'), item: longName && k === 0 ? 'とても長い品目の名前'.repeat(6) : '見本の品目' + k, qty: '1枚', amt: '110円' });
  return { ym: '2026-11', rid: 'T001', name: '見本 甲', issueDate: '2026/12/01', issuer: ['見本の施設', '見本県見本市1-2-3', 'TEL 000-0000-0000'],
    bank: 'お振込先：見本銀行　本店　普通　1234567　口座名義：ミホン', rows, total: 110 * n,
    tax: [{ label: '10%対象', amt: (110 * n) + '円', note: '（うち消費税 ' + Math.floor(110 * n * 10 / 110) + '円）' }], taxNote: '金額は税込です。' };
}
{
  const one = I.layout(inv(5), measure);
  t('行が少なければ1ページ', one.pages.length === 1, one.pages.length);
  const all = [].concat(...one.pages);
  const txt = all.filter(o => o.t === 'text').map(o => o.text);
  t('表題・宛名・ご請求金額・番号・発行者が入る', txt.includes('ご請求書') && txt.includes('見本 甲　様') && txt.includes('550円') && txt.some(s => s.includes('S202611-T001')) && txt.includes('見本の施設'));
  t('振込先と税の内訳が入る', txt.some(s => s.startsWith('お振込先：')) && txt.includes('10%対象'));
  const inside = all.every(o => o.t !== 'text' || (o.y > 0 && o.y <= I.SIZE.h - 40 && o.x >= 0 && o.x <= I.SIZE.w));
  t('全部 A4 の中', inside);

  const many = I.layout(inv(70), measure);
  t('行が多ければ改ページする', many.pages.length >= 3, many.pages.length);
  const bodyBottom = Math.max(...[].concat(...many.pages).filter(o => o.t === 'text' && !/^\d+ \/ \d+$/.test(o.text)).map(o => o.y));
  t('本文は下の余白より上（ページ番号の行を除く）', bodyBottom <= I.SIZE.h - 110, bodyBottom);
  const taxPages = many.pages.map((p, k) => p.some(o => o.text === '10%対象') ? k : -1).filter(k => k >= 0);
  t('税の内訳は1回だけ・最後のページ', taxPages.length === 1 && taxPages[0] === many.pages.length - 1, taxPages);
  t('ページ番号が全ページに n / N', many.pages.every((p, k) => p.some(o => o.text === (k + 1) + ' / ' + many.pages.length)));
  t('続きのページの頭に宛名と番号', many.pages.slice(1).every(p => p.some(o => /^ご請求書（続き）　見本 甲　様/.test(o.text || ''))));
  const rowsDrawn = [].concat(...many.pages).filter(o => o.t === 'text' && /^見本の品目\d+$/.test(o.text)).length;
  t('70行が全部描かれる（抜け・重複なし）', rowsDrawn === 70, rowsDrawn);

  const lng = I.layout(inv(3, true), measure);
  const parts = [].concat(...lng.pages).filter(o => o.t === 'text' && /とても長い/.test(o.text));
  const maxRight = Math.max(...parts.map(o => o.x + measure(o.text, o.s, o.b)));
  t('長い品目名は折り返し、数量の欄へはみ出さない', parts.length >= 2 && maxRight < I.SIZE.w - 118 - 200 - 100, { n: parts.length, maxRight });
  t('wrap は空でも1行', I.wrap('', 100, 20, measure).length === 1);

  /* 反証レビュー 2026-12-12: 月額の計算の式や長い単位名の数量が、品目の文字に重なって読めなくなっていた */
  const q = inv(2);
  q.rows[0] = { date: '2026年11月分', item: 'とろみ調整食品の見本の長い名前', qty: '270g（1回0.9g × 3回/日 × 30日）', amt: '1,100円' };
  q.rows[1] = { date: '2026/11/02', item: '次の行の品目', qty: '1枚', amt: '110円' };
  const ql = [].concat(...I.layout(q, measure).pages).filter(o => o.t === 'text');
  const itemParts = ql.filter(o => /とろみ|見本の長い|長い名前|名前$/.test(o.text) && o.al !== 'r');
  const qtyParts = ql.filter(o => o.al === 'r' && /270g|回|日）|×/.test(o.text));
  const itemRight = Math.max(...itemParts.map(o => o.x + measure(o.text, o.s, o.b)));
  const qtyLeft = Math.min(...qtyParts.map(o => o.x - measure(o.text, o.s, o.b)));
  t('長い数量は数量の欄の中で折り返し、品目の文字に重ならない', qtyParts.length >= 2 && itemParts.length >= 1 && itemRight + 8 <= qtyLeft, { itemRight, qtyLeft, n: qtyParts.length });
  const nextY = (ql.find(o => o.text === '次の行の品目') || {}).y;
  t('数量が折り返した行の次の行は、数量の最後の行より下に描く', nextY > Math.max(...qtyParts.map(o => o.y)), { nextY });
}

console.log('— 5. 渡した控え —');
{
  const rows = [
    { id: 1, resident: 'T001', action: 'give', method: 'hand', on: '2026-12-01', amount: 550, by: '見本 事務' },
    { id: 2, resident: 'T001', action: 'give', method: 'mail', on: '2026-12-02', amount: 550, by: '見本 事務' },
    { id: 3, resident: 'T001', action: 'void', voidOf: 2 },
    { id: 4, resident: 'T002', action: 'give', method: 'email', on: '2026-12-03', amount: 0 },
    { id: 5, resident: 'T002', action: 'void', voidOf: 4 },
    { id: 6, resident: 'T003', action: 'give', method: 'fax', on: '2026-12-03', amount: 1 },
    { id: 7, resident: '甲乙', action: 'give', method: 'hand', on: '2026-12-03', amount: 1 },
    null, 'x'
  ];
  const m = I.handover(rows);
  t('取り消された最後の行の前の「渡した」が今の控え', m.T001.cur.id === 1 && m.T001.cur.methodName === '手渡し' && m.T001.history.length === 2);
  t('全部取り消されたら今の控えなし（履歴は残る）', m.T002.cur === null && m.T002.history.length === 1 && m.T002.history[0].voided === true);
  t('渡し方・番号の形が違う行は捨てる', !m.T003 && !m['甲乙']);
  t('壊れた入力は空', Object.keys(I.handover(null)).length === 0);
  t('渡し方の名前', I.METHODS.hand === '手渡し' && I.METHODS.mail === '郵送' && I.METHODS.email === 'メール');
}

console.log('— 6. 記録の前の確かめ —');
{
  const ok = { ym: '2026-11', rid: 'T001', method: 'hand', on: '2026-12-01', amount: 550 };
  t('形が合えば空', I.checkHandover(ok, '2026-12-12') === '');
  t('月', I.checkHandover({ ...ok, ym: '2026-13' }, '2026-12-12') === 'badym');
  t('番号', I.checkHandover({ ...ok, rid: '見本' }, '2026-12-12') === 'badresident');
  t('渡し方', I.checkHandover({ ...ok, method: 'fax' }, '2026-12-12') === 'badmethod');
  t('明日までは良い・明後日は不可', I.checkHandover({ ...ok, on: '2026-12-13' }, '2026-12-12') === '' && I.checkHandover({ ...ok, on: '2026-12-14' }, '2026-12-12') === 'baddate');
  t('2020-01-01 より前は不可', I.checkHandover({ ...ok, on: '2019-12-31' }, '2026-12-12') === 'baddate');
  t('額は 0〜99,999,999 の整数', I.checkHandover({ ...ok, amount: -1 }) === 'badamount' && I.checkHandover({ ...ok, amount: 1.5 }) === 'badamount' && I.checkHandover({ ...ok, amount: 100000000 }) === 'badamount' && I.checkHandover({ ...ok, amount: 0 }) === '');
  /* DB 側（care-backend 統合 0195）も同じ規則で断る（同じ規則であることは care-backend の試験 sh-5 が確かめる） */
}

console.log('— 7. 画面 —');
{
  const ready = cut('invReady');
  t('作れるのは読み込んだ月が選んだ月と同じで、古くない時', /!ST\.billStale/.test(ready) && /\$\('billMonth'\)\.value\) === ST\.billMonth/.test(ready));
  t('締めた月だけ（作る・全員分の両方）', /!isClosed\(ST\.billMonth\)/.test(cut('invMake')) && /!isClosed\(ST\.billMonth\)/.test(cut('invMakeAll')) && /!isClosed\(ST\.billMonth\)/.test(cut('renderInvCard')));
  const gr = cut('invGroups');
  t('材料は絞り込みなしの全行（residentId・itemId を空で）', /residentId: '', itemId: ''/.test(gr) && !/ST\.billResident|ST\.billItem/.test(gr));
  t('数字は明細の紙と同じ関数（billTotal・taxSummary）', /SPL\(\)\.billTotal/.test(gr) && /SPL\(\)\.taxSummary/.test(cut('invData')));
  const pdfPath = ['invData', 'invPdfBlob', 'invDownload', 'invMakeOne', 'invMake', 'invMakeAll', 'invLoadJsPdf'].map(cut).join('\n');
  t('PDF の道に通信が無い', !/apiPost|fetch\(|XMLHttpRequest|\.rpc\(|sendBeacon|functions\.invoke/.test(pdfPath));
  t('PDF の道で端末に控えない', !/localStorage|sessionStorage|indexedDB|lsSet\(|caches\./.test(pdfPath));
  t('メールで送る仕組みは足していない（メールは渡し方の名前だけ）', !/mailto:/i.test(src));
  t('blob の URL は戻す', /URL\.revokeObjectURL\(url\)/.test(cut('invDownload')));
  t('作りかけの PDF は世代が違えば捨てる', (cut('invMakeOne').match(/gen !== ST\.invGen/g) || []).length >= 2);
  t('控えの遅れた答えは世代で捨てる', (cut('invLoadHandover').match(/gen !== ST\.invGen/g) || []).length >= 2);
  t('月を変えた・読み直した・台帳が動いたら世代を上げる',
    /ST\.invGen \+= 1/.test(cut('stepBillMonth')) && /ST\.invGen \+= 1/.test(cut('loadBill')) && /ST\.invGen \+= 1/.test(cut('markBillStale')) &&
    /\$\('billMonth'\)\.addEventListener\('change', function \(\) \{ ST\.invGen \+= 1/.test(src));
  t('現場の端末では控えを読まない・欄を出さない', /isFieldDevice\(\)/.test(cut('invLoadHandover')) && /isFieldDevice\(\)/.test(cut('renderInvCard')));
  const rpc = cut('invRpc');
  t('関数が無い（PGRST202・42883）・断り（42501）・ログインなしを見分ける', /PGRST202\|42883/.test(rpc) && /'42501'/.test(rpc) && /INV_LOGIN/.test(rpc));
  t('控えの欄が止まっても PDF のボタンは出す', /if \(ST\.invHoMode === 'ok'\)/.test(cut('renderInvCard')) && /'PDF を作る'/.test(cut('renderInvCard')));
  t('控えの読み書きは決まった3つの関数だけ', (src.match(/invRpc\('sup_handover_(list|put|void)'/g) || []).length === 3);
  t('欄は画面だけ（印刷しない）', /<div class="cd noprint" id="invCard" hidden>/.test(src));
  t('部品を読み込む', /<script src="sup-invoice-calc\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?"><\/script>/.test(src));
  t('作るボタンは作れない方には出さない', /if \(p\.length\) \{\s*ops\.appendChild\(h\('span'/.test(cut('renderInvCard')));
  t('取り消しは確かめてから', /SUDialog\.confirm\(/.test(cut('invVoid')));
  /* 反証レビュー 2026-12-12: 読む間に月を行き来して答えを捨てると「読み込み中…」のまま止まった／記録の後に月を変えると「まだ」のまま／読み込みのたびに2回読んだ */
  t('控えを読みに出した世代を控え、描く時に世代が違えば読み直す',
    /ST\.invHoGen = gen/.test(cut('invLoadHandover')) && /ST\.invHoMode === 'loading' && ST\.invHoGen !== ST\.invGen/.test(cut('renderInvCard')));
  t('記録・取り消しが入った後は世代が違っても読み直しの印を立てる',
    /invHoReload\(gen\)/.test(cut('invSaveForm')) && /invHoReload\(gen\)/.test(cut('invVoid')) && /ST\.invHoMode = 'off'/.test(cut('invHoReload')) &&
    !/if \(gen !== ST\.invGen\) return;/.test(cut('invSaveForm')));
  t('明細の読み込みでは控えを1回だけ読む（renderInvCard に任せる）', !/invLoadHandover\(\)/.test(cut('loadBill')) && /ST\.invHoMode = 'off'/.test(cut('loadBill')));
  t('部品は氏名を端末に残す口を持たない', !/localStorage|sessionStorage|fetch\(|XMLHttpRequest/.test(fs.readFileSync(path.join(ROOT, 'sup-invoice-calc.js'), 'utf8')));
}

console.log(`\n合格 ${pass} / 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
