/* 消耗品管理（supplies.html）のお支払いのご連絡の下書き・使った日・回収率の画面の守り（2026-12-15 本人指示）。字面の試験・架空データなし。
   実行: node check/unit/supplies_dun_page_test.js
   守りたいこと:
     1. 部品 sup-dun-calc.js を版つきで読み、公開の許可（.gitignore）と先読み（su-preload）にある
     2. 共通 DB へは sup_dun_list・sup_dun_put・sup_dun_void だけを呼ぶ。送るのは月・番号・何回目・使った日だけ（氏名・金額・文を送らない）
     3. 下書きの文・氏名・金額を端末に残さない・console に出さない・innerHTML を使わない・どこへも送らない（fetch・mailto・外部の AI を呼ばない）
     4. 「写す」と「使った日の記録」は別の操作（写すだけでは記録しない）。閉じたら下書きの文を消す
     5. 下書きの欄は画面だけ（noprint の箱の中）。表に「期日内の入金」「連絡の後の入金」の列がある
     6. 使った日の記録を読めない時も、入金の札の控えを消さない（入金の記録とは別の関数）。読み直した後の答えは世代で捨てる
     7. 使い方（help.html）の消耗品管理の節に下書きの使い方がある */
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
const B = src.indexOf('お支払いのご連絡の下書きと使った日・回収率（2026-12-15 本人指示）');
const E = src.indexOf('入金の記録と月ごとの表・freee の入金の CSV の当て（2026-12-13 本人指示）', B);
const sec = src.slice(B, E);
t('下書きの区画を切り出せる', B > 0 && E > B && sec.length > 3000, [B, E]);

console.log('— 1. 部品 —');
const ver = (src.match(/<script src="sup-dun-calc\.js\?v=(\d{4}-\d{2}-\d{2}(?:\.\d+)?)"><\/script>/) || [])[1];
t('sup-dun-calc.js を版つきで読む', !!ver);
t('先読みにも同じ版がある', src.indexOf('<link rel="preload" as="script" href="sup-dun-calc.js?v=' + ver + '">') > 0);
t('公開の許可（.gitignore）にある', /^!\/sup-dun-calc\.js$/m.test(gi));

console.log('— 2. 共通 DB の呼び方 —');
const rpcs = (sec.match(/invRpc\('([a-z_]+)'/g) || []).map((x) => x.slice(8, -1));
t('呼ぶのは sup_dun_list・sup_dun_put・sup_dun_void だけ', rpcs.length === 3 && rpcs.join() === 'sup_dun_list,sup_dun_put,sup_dun_void', rpcs);
const put = (sec.match(/invRpc\('sup_dun_put', \{[^}]*\}/) || [''])[0];
t('送る項目は月・番号・何回目・使った日だけ', (put.match(/\bp_[a-z]+(?=:)/g) || []).sort().join() === 'p_kind,p_on,p_resident,p_ym', put);
t('氏名・金額・文を送らない', !/name|billed|amount|value|draft/i.test(put), put);
t('ほかの区画から sup_dun_* を呼ばない', (src.match(/invRpc\('sup_dun_/g) || []).length === 3);

console.log('— 3. 残さない・送らない —');
t('端末に書かない（localStorage・sessionStorage・indexedDB・lsSet）', !/localStorage|sessionStorage|indexedDB|lsSet\(/.test(sec));
t('console に出さない', !/console\./.test(sec));
t('innerHTML を使わない', !/innerHTML|insertAdjacentHTML|outerHTML/.test(sec));
t('どこへも送らない（fetch・XMLHttpRequest・mailto・sendBeacon・location・外部の AI）', !/fetch\(|XMLHttpRequest|mailto|sendBeacon|location\.|su-ai|SUAi|aiCall/.test(sec));
t('下書きは sup-dun-calc.js の draft で画面の中で組み立てる', /DCALC\(\)\.draft\(1, o\)/.test(sec) && /DCALC\(\)\.draft\(2, o\)/.test(sec));
t('振込先・問い合わせ先は明細の紙と同じ読み方（billBankText・施設情報の施設）', /bank: billBankText\(\)/.test(sec) && /SUFacility\.office\('施設'\)/.test(sec));

console.log('— 4. 写すと記録は別 —');
const copyFn = (sec.match(/function dunCopy\(k\) \{[\s\S]*?\n\}/) || [''])[0];
t('写すだけでは記録しない（dunCopy は共通 DB を呼ばない）', copyFn.length > 100 && !/invRpc|dunSave/.test(copyFn), copyFn.length);
t('写すのはクリップボードだけ', /navigator\.clipboard\.writeText\(t\)/.test(copyFn));
t('閉じたら下書きの文を消す', /function dunClose\(\) \{[\s\S]{0,200}\$\('payDun1'\)\.value = ''; \$\('payDun2'\)\.value = '';/.test(sec));
t('取り消しは確かめの窓を出す', /SUDialog\.confirm\(r\.kind \+ '回目・'/.test(sec));
t('記録の前に DB と同じ規則で確かめる', /DCALC\(\)\.checkUse\(o, SPL\(\)\.today\(\)\)/.test(sec));

console.log('— 5. 画面だけ・表 —');
const card = src.indexOf('<div class="cd noprint" id="payCard" hidden>'), dun = src.indexOf('<div id="payDun"'), bill = src.indexOf('<div id="billSheet">');
t('下書きの欄は月ごとの表の箱（noprint）の中', card > 0 && dun > card && dun < bill, [card, dun, bill]);
t('表に「期日内の入金」「連絡の後の入金」の列', /<th scope="col" class="num">期日内の入金<\/th><th scope="col" class="num">連絡の後の入金<\/th>/.test(src));
t('予定日を過ぎた一覧に「ご連絡」の列と「連絡の下書き」', /<th scope="col">ご連絡<\/th><th scope="col">操作<\/th>/.test(src) && /text: '連絡の下書き'/.test(src));
t('割合は sup-dun-calc.js の rates・rateText', /DCALC\(\)\.rates\(P\.L, ST\.dunMode === 'ok' \? ST\.dunRows : null, P\.from, P\.to, today\)/.test(src) && /DCALC\(\)\.rateText\(rt\.ontime\)/.test(src));

console.log('— 6. 断られた時・世代 —');
t('使った日を読めない時に入金の札の控えを消さない', !/payMenuWrite|payModeOf/.test(sec));
t('使った日の答えは payGen と dunGen の両方で捨てる（最後に出した読み込みだけ）', /ST\.dunGen \+= 1;/.test(sec)
  && /invRpc\('sup_dun_list'[\s\S]{0,120}if \(gen !== ST\.payGen \|\| dgen !== ST\.dunGen\) return;/.test(sec)
  && /\}\)\.catch\(function \(e\) \{\n    if \(gen !== ST\.payGen \|\| dgen !== ST\.dunGen\) return;/.test(sec));
t('記録・取り消しの後の読み直しは、表に今出ている期間で行う', /function dunReload\(\) \{\n  if \(ST\.payListMode === 'ok' && ST\.payList\) dunLoad\(ST\.payList\.from, ST\.payList\.to, true\);/.test(sec)
  && (sec.match(/dunReload\(\);/g) || []).length === 2);
t('月ごとの表を読み込む時に使った日も読む', /dunLoad\(from, to\);/.test(src));
t('読み込んだ期間に無くなった請求書の下書きは閉じる（入金を確かめた後は開いたまま）', /var inv = dunFindInv\(O\.ym, O\.rid\);\n  if \(!inv\) \{ dunClose\(\); return; \}/.test(sec) && /id="payDunPaid"/.test(src));
t('結果の文は、その請求書の窓がまだ開いている時だけ出す', /function dunStateFor\(key, kind, title, detail\) \{\n  if \(ST\.dunOpen && dunKey\(ST\.dunOpen\) === key\)/.test(sec));
t('記録・取り消しの失敗は読み込みと別の文', /var DUN_SAVE_ERR = '記録できませんでした。/.test(sec) && !/DUN_NOTE\[md\] \|\| DUN_NOTE\.err\)\);\n  \}\)\.then/.test(sec));
t('人が直した下書きの文は作り直しで上書きしない', /var edited1 = !force && t1\.value !== O\.base1/.test(sec) && /if \(!edited1\) \{ t1\.value = n1; O\.stale1 = false; \}/.test(sec));
t('施設情報に無い項目は欄で知らせ、読めたら入れ直す', /id="payDunMiss"/.test(src) && /miss\.push\('振込先'\)/.test(sec) && /dunRender\(\);\s+\/\* 開いている下書きの振込先/.test(src));
t('予定日を過ぎた未入金でなくなった時（入金済み・一部・予定日が先・予定日なし）は送らない知らせを出す', /var stt = PCALC\(\) \? PCALC\(\)\.status\(inv, SPL\(\)\.today\(\)\) : 'over';/.test(sec) && ['paid:', 'part:', 'wait:', 'nodue:'].every((k) => sec.includes(k)));
t('予定日・請求額は今の記録から取り直す', /if \(inv\.pay && inv\.pay\.due\) O\.due = inv\.pay\.due;\n  O\.billed = inv\.billed;/.test(sec));
t('直した文の元が変わったら知らせる', /if \(edited1 && n1 !== O\.base1\) O\.stale1 = true;/.test(sec) && /で作り直していません。送る前に文を確かめてください。/.test(sec));
t('施設情報が読めなかった時は「読み込み中」と出さない', /ST\.dunFacDone \? '⚠ 施設情報を読めなかったため/.test(sec) && /SUFacility\.onReady\(function \(\) \{\n    ST\.dunFacDone = true;/.test(src));
t('取り消しの失敗は「取り消せませんでした」の文', /var DUN_VOID_ERR = '取り消せませんでした。/.test(sec) && /md === 'err' \? DUN_VOID_ERR/.test(sec));
t('送っている間に押した記録・取り消しは黙って捨てない', (sec.match(/DUN_BUSY\)/g) || []).length === 2);
t('使った日の読み込み中は下書きを作り直さない', /var hold = !force && ST\.dunMode === 'loading';/.test(sec));
t('取り消しが済んだら「送っています」を消す', /throw new Error\('INV_DB'\);\n      dunStateFor\(key, '', '', ''\);/.test(sec));
t('下書きの欄は自動入力・綴りの確かめをしない', /<textarea id="payDun1" rows="9" autocomplete="off" spellcheck="false">/.test(src) && /<textarea id="payDun2" rows="9" autocomplete="off" spellcheck="false">/.test(src));
t('月ごとの表が読めなかった時は下書きを閉じる', /ST\.payListMode = md; ST\.payList = null;\n    dunClose\(\);/.test(src));

console.log('— 7. 使い方 —');
const hs = help.indexOf('id="sec-supplies"'), he = help.indexOf('<section', hs + 10);
const hsec = help.slice(hs, he > hs ? he : undefined);
t('使い方の消耗品管理の節に下書きの使い方がある', hs > 0 && /連絡の下書き/.test(hsec) && /使った日を記録する/.test(hsec) && /期日内の入金/.test(hsec), hs);

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
