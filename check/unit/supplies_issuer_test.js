/* 消耗品管理（supplies.html）の明細・料金表の発行者と、事務所向けの案内の言い換え（2026-10-09・監査10月版 #14・本人決定 2a）。
   1. 施設名・住所・電話は施設情報（SUFacility.office('施設')）から、担当者はこの端末の設定（spl_issuer）から。無い項目は行ごと出さない
   2. 何も無ければ欄ごと出さない（紙面は以前のまま）。文字は textContent
   3. 画面の案内に「GAS の setup」「GAS のエディタ」のような技術用語を出さない
   4. 版が古い時の案内は管理者に頼む言い方・施設情報が読めた時の描き直しは刷り方に合わせる（2026-10-12・監査10月版 v2 第2・3手） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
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
function makeBox(facOffice, facData, store) {
  const els = {};
  const mkEl = () => ({ children: [], hidden: true, textContent: '', value: '', appendChild(c) { this.children.push(c); } });
  const box = {
    JSON, String,
    window: { SUFacility: facOffice === undefined ? undefined : { office: () => facOffice, get: () => facData } },
    localStorage: null,
    store: store || {},
    document: { createElement: () => ({ textContent: '' }) },
    $: id => (els[id] = els[id] || mkEl()),
    clearNode: n => { if (n) n.children = []; },
    txt: v => (v == null ? '' : String(v)),
    lsGet: k => (k in box.store ? box.store[k] : null),
    lsSet: (k, v) => { box.store[k] = String(v); },
    ISSUER_KEY: 'spl_issuer'
  };
  box.SUFacility = box.window.SUFacility;
  vm.createContext(box);
  vm.runInContext([cut('issuerStaff'), cut('issuerLines'), cut('renderIssuer'), cut('renderIssuerSettings'), cut('onSaveIssuer')].join('\n'), box);
  box.els = els;
  return box;
}

console.log('\n— 1. 発行者の行 —');
{
  const b = makeBox({ name: '架空', formalName: '有料老人ホーム 架空', address: '架空市1-2-3', tel: '000-000-0000' }, { facilityName: '架空' }, { spl_issuer: JSON.stringify({ staff: '架空 花子' }) });
  t('施設の正式名・住所・TEL・担当の順', b.issuerLines().join('|') === '有料老人ホーム 架空|架空市1-2-3|TEL 000-000-0000|担当：架空 花子', b.issuerLines());
  b.renderIssuer('billIssuer');
  t('明細の欄に4行・出す', b.els.billIssuer.children.length === 4 && b.els.billIssuer.hidden === false, b.els.billIssuer);
  const b2 = makeBox({ name: '架空', formalName: '', address: '', tel: '000-000-0000' }, { facilityName: '架空ホーム' }, {});
  t('住所が無ければ住所の行は出さない・担当が空なら担当の行も出さない・正式名が無ければ施設名', b2.issuerLines().join('|') === '架空ホーム|TEL 000-000-0000', b2.issuerLines());
  const b3 = makeBox(undefined, null, {});
  b3.renderIssuer('sheetIssuer');
  t('施設情報も担当も無ければ欄ごと出さない（紙面は以前のまま）', b3.issuerLines().length === 0 && b3.els.sheetIssuer.hidden === true, b3.els.sheetIssuer);
}

console.log('\n— 1b. 登録番号（2026-11-13 第6段 SP-03）—');
{
  const OFF = { name: '架空', formalName: '有料老人ホーム 架空', address: '架空市1-2-3', tel: '000-000-0000' };
  const b = makeBox(OFF, { facilityName: '架空' }, { spl_issuer: JSON.stringify({ staff: '架空 花子' }) });
  b.window.SUFacility.invoiceNo = () => 'T0000000000001';
  t('施設情報に登録番号がある時だけ、TEL の後・担当の前に1行足す', b.issuerLines().join('|') === '有料老人ホーム 架空|架空市1-2-3|TEL 000-000-0000|登録番号 T0000000000001|担当：架空 花子', b.issuerLines());
  b.renderIssuer('billIssuer');
  t('明細の欄に5行（文字は textContent）', b.els.billIssuer.children.length === 5 && b.els.billIssuer.children[3].textContent === '登録番号 T0000000000001', b.els.billIssuer.children);
  const b2 = makeBox(OFF, { facilityName: '架空' }, {});
  b2.window.SUFacility.invoiceNo = () => '';
  t('登録番号が空なら行を作らない（今の紙のまま）', b2.issuerLines().join('|') === '有料老人ホーム 架空|架空市1-2-3|TEL 000-000-0000', b2.issuerLines());
  const b3 = makeBox(OFF, { facilityName: '架空' }, {});
  t('読み口の無い古い部品でも止まらず、行を作らない', b3.issuerLines().join('|') === '有料老人ホーム 架空|架空市1-2-3|TEL 000-000-0000', b3.issuerLines());
  t('振込先は発行者の欄に入れない', !/振込|口座/.test(cut('issuerLines')));
}

console.log('\n— 2. 担当者の保存 —');
{
  const b = makeBox({ name: '', formalName: '', address: '', tel: '' }, {}, {});
  b.$('issuerStaff').value = '  架空 次郎  ';
  b.onSaveIssuer();
  t('前後の空白を落として spl_issuer に保存', JSON.parse(b.store.spl_issuer).staff === '架空 次郎', b.store);
  t('保存した担当者が印刷される内容に出る', /担当：架空 次郎/.test(b.els.issuerPreview.textContent), b.els.issuerPreview.textContent);
  b.$('issuerStaff').value = 'x'.repeat(80);
  b.onSaveIssuer();
  t('40字までに切る', JSON.parse(b.store.spl_issuer).staff.length === 40, '');
  const bad = makeBox(undefined, null, { spl_issuer: '{壊れた' });
  t('壊れた控えでも例外を出さず空として扱う', bad.issuerStaff() === '', '');
}

console.log('\n— 3. 紙面と案内 —');
t('明細と料金表の両方に発行者の欄がある（最初は hidden）', /<div class="issuer" id="billIssuer" hidden><\/div>/.test(src) && /<div class="issuer" id="sheetIssuer" hidden><\/div>/.test(src), '');
t('明細と料金表を作る時に発行者の欄を入れる', /\$\('billDate'\)\.textContent = [^\n]+\n\s*renderIssuer\('billIssuer'\);/.test(src) && /\$\('sheetDate'\)\.textContent = [^\n]+\n\s*renderIssuer\('sheetIssuer'\);/.test(src), '');
t('★入居者ごとに改ページで刷る時は、各人の紙に発行者の欄を入れる（上の1か所は隠す）', /var iss = issuerLines\(\);[\s\S]{0,200}sec\.appendChild\(ib\);/.test(cut('renderBillByResident')) && /if \(!on\) \$\('billIssuer'\)\.hidden = true; else renderIssuer\('billIssuer'\);/.test(cut('setBillFlat')), '');
t('担当者の欄は役職名を入れる運用と分かる（個人の氏名は入れない・本人決定）', /担当者（役職名。空なら印刷しない）/.test(src) && /個人の氏名は入れない/.test(src), '');
t('施設情報の部品を読み込む', /<script src="su-facility\.js\?v=[^"]+"><\/script>/.test(src), '');
const visible = src.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
t('画面の案内に「GAS の setup」「GAS のエディタ」「GAS の新しい版」を出さない', !/GAS の setup|GAS のエディタ|GAS の新しい版/.test(visible), (visible.match(/GAS の[^。'"]{0,20}/g) || []).slice(0, 5));

/* 2026-10-12・監査10月版 v2 消耗品 第2手: 版が古い時の案内は「管理者に頼む」言い方にそろえる（手順は画面に出さない） */
const ask = (/var ADMIN_GAS_ASK = '([^']+)';/.exec(src) || [])[1] || '';
t('★管理者に頼む一文が1か所で決めてある', /管理者に/.test(ask) && /新しい版で公開し直して/.test(ask), ask);
t('★「GASの版を確かめ」の言い方は残っていない', !/GASの版を確かめ/.test(visible), (visible.match(/GASの版[^'"]{0,20}/g) || []));
t('サーバーが対応していない操作（unknown_action）の案内は、管理者に頼む一文を使う', /unknown_action: '[^'\n]*' \+ ADMIN_GAS_ASK,/.test(src));
t('一覧・出庫が応答に無い時の案内も、読み直しても直らなければ管理者に頼む', (src.match(/もう一度読み込んでも直らない時は、' \+ ADMIN_GAS_ASK/g) || []).length === 2);

/* 2026-10-12・監査10月版 第3版 10: 接続先の案内・欄の名前にも技術用語（GAS・/exec・公開設定）を出さない。
   入力欄の見本（placeholder の URL の形）は受け取る URL そのものの形なので対象外 */
{
  const shown = visible.replace(/placeholder="[^"]*"/g, '');
  const jargon = shown.match(/GAS側|消耗品管理GAS|GAS の \/exec|の \/exec|末尾が \/exec|公開設定/g) || [];
  t('★接続先の案内・欄の名前に「GAS側」「消耗品管理GAS」「/exec」「公開設定」を出さない', jargon.length === 0, jargon);
  t('★接続先URLは「管理者から受け取ったURL」と見比べる言い方にそろえる', /var CFG_URL_CHECK = '[^']*管理者から受け取ったURL[^']*';/.test(src) && (src.match(/CFG_URL_CHECK\)/g) || []).length + (src.match(/CFG_URL_CHECK \+ ADMIN_ACCESS_ASK\)/g) || []).length >= 3, '');
  t('★欄の名前は「接続先URL（管理者から受け取ったURL）」', /<label for="cfgUrl">接続先URL（管理者から受け取ったURL）<\/label>/.test(src), '');
}

/* 2026-10-12・監査10月版 v2 消耗品 第3手: 施設情報が読めた時、入居者ごとの刷り方では上の1か所を出さず、明細を描き直す */
{
  const h0 = src.indexOf('SUFacility.onReady(function () {');
  let i = src.indexOf('{', h0), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) break; } }
  const body = src.slice(src.indexOf('{', h0) + 1, i);
  const run = (page, moves) => {
    const calls = [];
    const box = { ST: { billPage: page, billMoves: moves }, renderIssuerSettings: () => calls.push('settings'),
      renderBill: () => calls.push('bill'), renderIssuer: id => calls.push('issuer:' + id) };
    vm.createContext(box); vm.runInContext('(function(){' + body + '})()', box);
    return calls;
  };
  const a1 = run('byResident', [{ id: 'm1' }]);
  t('★入居者ごと・明細あり: 上の欄は出さず、明細ごと描き直す（各人の紙に住所などが入る）', a1.indexOf('issuer:billIssuer') < 0 && a1.indexOf('bill') >= 0, a1);
  const a2 = run('byResident', null);
  t('★入居者ごと・明細なし: 上の欄を出さない・描き直しもしない（読み込み中の表示を消さない）', a2.indexOf('issuer:billIssuer') < 0 && a2.indexOf('bill') < 0, a2);
  const a3 = run('flat', [{ id: 'm1' }]);
  /* 2026-12-08 反証レビュー: 1枚続きも明細ごと描き直す（後から届いた登録番号・振込先で、内訳・※・振込先の欠けた紙を刷らない）。
     上の1か所の発行者の欄は renderBill の中で入れる */
  const rb = (src.match(/\nfunction renderBill\(\) \{[\s\S]*?\n\}/) || [''])[0];
  t('1枚続き・明細あり: 明細ごと描き直し、上の1か所の発行者の欄は renderBill の中で入れる', a3.indexOf('bill') >= 0 && /renderIssuer\('billIssuer'\);/.test(rb), a3);
  const a4 = run('flat', null);
  t('1枚続き・明細なし: 今までどおり上の1か所に発行者の欄だけを入れる', a4.indexOf('issuer:billIssuer') >= 0 && a4.indexOf('bill') < 0, a4);
  t('どの刷り方でも、設定のプレビューと料金表の欄は描き直す', [a1, a2, a3].every(c => c.indexOf('settings') >= 0 && c.indexOf('issuer:sheetIssuer') >= 0));
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
