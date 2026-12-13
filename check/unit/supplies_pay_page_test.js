/* 消耗品管理（supplies.html）の入金の記録・月ごとの表・freee の入金の CSV の画面の守り（2026-12-13 本人指示）。字面の試験・架空データなし。
   実行: node check/unit/supplies_pay_page_test.js
   守りたいこと:
     1. 部品 sup-pay-calc.js を版つきで読み、公開の許可（.gitignore）と先読み（su-preload）にある
     2. 共通 DB へは sup_payment_list・sup_payment_put だけを呼ぶ。送るのは番号・月・日・方法・額・どこからだけ（氏名・摘要を送らない）
     3. CSV の中身（摘要＝振込人の名前）と入金の記録を端末に残さない（入金の区画で localStorage・sessionStorage・indexedDB に書くのは札の控え sup_menu_due だけ）
        console に出さない・innerHTML を使わない
     4. 取り込みの✔︎は初め外す（pk.on は false から）・候補が無い行は✔︎も選べない・取り込む前に確かめの窓を出す
     5. 現場端末では入金の区画を出さず、札の控えも書かない。関数が無い・断られた時は前の控えを消す
     6. 欄は画面だけ（noprint）。月を変えた・読み直した後の答えは世代で捨てる
     7. 使い方（help.html）の消耗品管理の節に入金の記録と CSV の取り込みがある */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'supplies.html'), 'utf8');
const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
const help = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8');
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
const B = src.indexOf('入金の記録と月ごとの表・freee の入金の CSV の当て（2026-12-13 本人指示）');
const E = src.indexOf('月次集計（管理者）', B);
const sec = src.slice(B, E);
t('入金の区画を切り出せる', B > 0 && E > B && sec.length > 5000, [B, E]);

console.log('— 1. 部品 —');
t('sup-pay-calc.js を版つきで読む', /<script src="sup-pay-calc\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?"><\/script>/.test(src));
t('先読みにも同じ版がある', /<link rel="preload" as="script" href="sup-pay-calc\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?">/.test(src));
t('公開の許可（.gitignore）にある', /^!\/sup-pay-calc\.js$/m.test(gi));

console.log('— 2. 共通 DB の呼び方 —');
const rpcs = (sec.match(/invRpc\('([a-z_]+)'/g) || []).map((x) => x.slice(8, -1));
t('呼ぶのは sup_payment_list・sup_payment_put だけ', rpcs.length >= 3 && rpcs.every((n) => n === 'sup_payment_list' || n === 'sup_payment_put'), rpcs);
const puts = sec.match(/invRpc\('sup_payment_put', \{[^}]*\}/g) || [];
t('送る項目は番号・月・予定日・確かめた日・方法・額・どこからだけ', puts.length === 2 && puts.every((p) => {
  const keys = (p.match(/\bp_[a-z]+(?=:)/g) || []).sort().join();
  return keys === 'p_amount,p_due,p_method,p_paid,p_resident,p_src,p_ym';
}), puts);
t('摘要（memo）・氏名（name・nameOf）を送らない', puts.every((p) => !/memo|name/i.test(p)));

console.log('— 3. 端末に残さない —');
const stores = sec.match(/(localStorage|sessionStorage|indexedDB)\.[a-zA-Z]+\(([^)]*)\)/g) || [];
t('端末に書くのは札の控え（PAY_MENU_KEY）だけ', stores.length >= 1 && stores.every((x) => /\.(getItem|setItem|removeItem)\(PAY_MENU_KEY/.test(x)), stores);
t('札の控えは sup_menu_due', /var PAY_MENU_KEY = 'sup_menu_due';/.test(sec));
t('札の控えの中身は sup-pay-calc.js の menuDue（日付と数えた日だけ）', /PCALC\(\)\.menuDue\(due, SPL\(\)\.today\(\)\)/.test(sec));
t('lsSet で書くのは集計の月だけ（UI の状態）', (sec.match(/lsSet\(([^,]+),/g) || []).every((x) => x === 'lsSet(UI_KEYS.month,'));
t('console に出さない', !/console\./.test(sec));
t('innerHTML を使わない', !/innerHTML|insertAdjacentHTML|outerHTML/.test(sec));

console.log('— 4. 取り込み —');
t('✔︎は初め外す', /if \(!pk\) \{ var k1 = [^;]+; pk = \{ on: false,/.test(sec));   // 2026-12-13 反証レビュー指摘1 で、読み直しの時に選択を捨てる形へ書き直した（意味は同じ）
t('候補が無い行は✔︎・選ぶ欄・方法を選べない', /cb\.disabled = !m\.cands\.length;/.test(sec) && /sel\.disabled = !m\.cands\.length;/.test(sec) && /ms\.disabled = !m\.cands\.length;/.test(sec));
t('候補が2人以上なら初めは選ばない（1人の時だけ選んだ形で出す）', /var k1 = keys\.length === 1 \? keys\[0\] : '';/.test(sec) && /keys = m\.cands\.map\(function \(cd\) \{ return cd\.ym \+ '\|' \+ cd\.rid; \}\)/.test(sec));
t('取り込む前に確かめの窓', /SUDialog\.confirm\(picks\.length \+ '件の入金を記録に残します/.test(sec));
t('同じ請求書を2つの行に当てると止める', /PCALC\(\)\.checkPicks\(picks\)\.length/.test(sec));
t('取り込む時に請求額と CSV の額が同じで、まだ入金を確かめていないかを確かめ直す', /if \(!inv \|\| inv\.billed !== m\.row\.amount \|\| \(inv\.pay && inv\.pay\.paid\)\) return;/.test(sec));
t('取り込む時に、当てる請求書が今の候補にあるかを確かめ直す（反証レビュー指摘1）', /if \(!m\.cands\.some\(/.test(sec));
t('読み直しで候補から外れた請求書の選択と✔︎は捨てる（反証レビュー指摘1）', /if \(pk && pk\.key && keys\.indexOf\(pk\.key\) < 0\) pk = null;/.test(sec));
t('途中で止まった残りも取り込めなかった分に数える（反証レビュー指摘2）', /ng = picks\.length - done - skip;/.test(sec));
t('取り込みの間は読み込み・手の記録を止める（反証レビュー指摘2）', (sec.match(/if \(BUSY\.payCsv\)/g) || []).length === 2);
t('方法の既定は請求書の予定に入れた方法（反証レビュー指摘3）', /function payCsvMethodOf\(key\)/.test(sec) && !/method: 'transfer' \}/.test(sec));
t('取り込みは src: csv', /p_src: 'csv'/.test(sec));

console.log('— 5. 現場端末・断られた時 —');
t('札の控えは現場端末では書かない', /function payMenuWrite\(due\) \{\n  if \(isFieldDevice\(\)\) return;/.test(sec));
t('関数が無い・断られた時は前の控えを消す', /if \(md === 'nofn' \|\| md === 'denied'\) payMenuWrite\('clear'\);/.test(sec));
t('月ごとの表は現場端末・管理者でない時は出さない', /if \(isFieldDevice\(\) \|\| !PCALC\(\) \|\| !SPL\(\) \|\| !isAdmin\(\)\) \{ card\.hidden = true; return; \}/.test(sec));
t('選んだ月の入金は現場端末では読まない', /if \(!PCALC\(\) \|\| isFieldDevice\(\) \|\| !YM_RE\.test\(ym\)\) \{ ST\.payMode = 'off'; return; \}/.test(sec));

console.log('— 6. 画面だけ・世代 —');
t('月ごとの表の箱は noprint', /<div class="cd noprint" id="payCard" hidden>/.test(src));
t('入金の欄（payForm）は請求書の箱（noprint）の中', src.indexOf('id="payForm"') > src.indexOf('id="invCard"') && src.indexOf('id="payForm"') < src.indexOf('id="payCard"'));
t('選んだ月の答えは invGen で捨てる', /var ym = ST\.billMonth, gen = ST\.invGen;[\s\S]{0,400}if \(gen !== ST\.invGen\) return;/.test(sec));
t('月ごとの表の答えは payGen で捨てる', /var gen = ST\.payGen;[\s\S]{0,400}if \(gen !== ST\.payGen\) return;/.test(sec));
t('控えを読み直す時に入金も読み直す（前の月の入金を残さない）', /ST\.payInv = null; ST\.payMode = 'off'; payCloseForm\(\);/.test(src));
t('CSV の取り込みで共通 DB が断った確かめ済み（paidalready・統合 0217）は、取り込めなかった数と分けて数える',
  /else if \(d\.error === 'paidalready'\) skip \+= 1;/.test(sec) && /ng = picks\.length - done - skip;/.test(sec)
  && /別の端末ですでに入金を確かめていたため、取り込みませんでした/.test(sec));

console.log('— 7. 使い方 —');
const hs = help.indexOf('id="sec-supplies"'), he = help.indexOf('<section', hs + 10);
const hsec = help.slice(hs, he > hs ? he : undefined);
t('使い方の消耗品管理の節に入金の記録と CSV の取り込みがある', hs > 0 && /入金/.test(hsec) && /CSV/.test(hsec), hs);

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
