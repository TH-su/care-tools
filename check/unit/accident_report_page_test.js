/* 事故報告書の画面（accident-report.html）の守りの試験（2026-11-28 新設・本人指示）
   実行: node check/unit/accident_report_page_test.js
   守ること:
     1. 現場の端末の止め → ログインの役割の確かめ（su-app-gate.js の accident-report）→ 中身を読む、の順。止めの前・確かめの前に何も読まない
     2. 遅れて届いた応答は世代（gen）で捨てる。入居者マスタの1人分は、返ってきた番号が選んだ方と同じ時だけ使う
     3. 保存済みの報告を開いた時は入居者マスタの値で上書きしない（入れ直しのボタンを押した時だけ）
     4. 通信は共通 DB の acc_list・acc_save・acc_cancel と入居者マスタの読み取り（SUResRead）だけ。Google へは送らない
     5. 端末に残すのは入力／紙の見た目の切り替え（acc_pane）と、一覧か集計か（acc_view・'home'・'stats' だけ）と、メニューの札の控え（acc_menu_due・期限の日付と件数だけ）。
        console.log・service worker・外の配信元なし（2026-12-06 に acc_view・acc_menu_due を足した・本人指示）
     6. 印刷は SUPrint の 'accident'（A4 縦）。様式の紙には右上の施設名・印刷日の印は付けない（印は月ごとの集計の紙 'accstats' の枠の1か所だけ・2026-12-06）。
        水色の枠は印刷でも白くしない。紙に zoom・transform を使わない
     9. 提出の期限の見張りと月ごとの集計（2026-12-06）: 表の読み取りは data の5つの鍵だけ・取り消した行も印つきで読む・1000件ずつ5000件まで・世代と読み直しの番号の守り・0件の守り、
        「この報告を市へ出した」の印・読み直す・施設情報が読めない時の文・
        期限の欄・集計の画面・集計の紙（'accstats'・施設情報の門）・acc_view の白リスト・期限の無い時は acc_menu_due を消す
     7. 見出しの「← メニュー」・使い方（su-shell.js）・不具合の報告（su-report.js）・共通部品の版
     8. 保存していないまま印刷を押したら先に保存し、保存できなければ刷らない。保存していない変更は離れる前に確かめる
   画面のコードは書き換えず、ソースを読むだけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const H = fs.readFileSync(path.join(ROOT, 'accident-report.html'), 'utf8');
const GATE = fs.readFileSync(path.join(ROOT, 'su-app-gate.js'), 'utf8');
const SHELL = fs.readFileSync(path.join(ROOT, 'su-shell.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
const scriptStart = H.indexOf('<script>\n\'use strict\';');
const JS = H.slice(scriptStart, H.indexOf('</script>', scriptStart));
const fn = (name) => { const i = JS.indexOf('\nfunction ' + name + '('); if (i < 0) return ''; const j = JS.indexOf('\nfunction ', i + 10); return JS.slice(i, j < 0 ? undefined : j); };
const CSS = H.slice(H.indexOf('<style>'), H.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, (c) => (/═══ 紙/.test(c) ? '/* ═══ 紙 */' : ''));

console.log('1. 起動の順');
const boot = fn('boot_');
/* 2026-12-18 本人指示「事務所と同じに全部」: 現場の端末でも ?view=hiyari が無ければ事故報告書を開く（端末の用途では止めない）。
   ログインの役割（su-app-gate の accident-report）は今までどおり起動で確かめ、ヒヤリの画面の分かれ目はその前 */
const iHy = boot.indexOf('hyView_()'), iGate = boot.indexOf("SUAppGate.run('accident-report'");
t('現場の端末でも端末の用途では止めず、?view=hiyari の分かれ目の後にログインの役割を確かめる', iHy > 0 && iGate > iHy && boot.indexOf('isField()') < 0, { iHy, iGate });
t('確かめの前（起動）では中身を読まない', !/rpc_\(|resRead_\(|loadHome_\(|lsGet\(/.test(boot));
t('部品が無い時は開かない（案内だけ）', /if\(!window\.SUAppGate\)/.test(boot) && /読み込めませんでした/.test(boot));
t('開ける時だけ続き（startApp_）を呼び、続きが中身を読む', /if\(!ok\)\{ view='gate'; return 'gate'; \}\s*return startApp_\(\);/.test(boot) && /loadHome_\(\)/.test(fn('startApp_')));
t('su-app-gate.js を画面のスクリプトより前に読む・版は全画面と同じ', (function () {
  const i = H.indexOf('<script src="su-app-gate.js?v='); const v = (H.match(/su-app-gate\.js\?v=([^"]+)"/) || [])[1];
  const other = (fs.readFileSync(path.join(ROOT, 'equip-log.html'), 'utf8').match(/su-app-gate\.js\?v=([^"]+)"/) || [])[1];
  return i > 0 && i < scriptStart && v && v === other;
})());
t('su-app-gate.js の一覧に事故報告書（既定は事務所も現場も開ける・2026-12-18 本人指示）', /\{ key: 'accident-report', href: 'accident-report\.html', ic: '[^']+', nm: '事故報告書', def: \{ office: true, field: true \} \}/.test(GATE));
/* 2026-12-08 本人指示: ?view=hiyari はヒヤリハットを書く画面だけを開く（事故報告書の部品は動かさない）。現場の端末は 2026-12-18 から事故報告書も開く */
{ const hb = fn('bootHy_');
t('?view=hiyari はヒヤリハットの画面だけ（事故報告書の画面・一覧・名簿・期限の材料に進まない）', /if\(hyView_\(\)\) return bootHy_\(\);/.test(fn('boot_'))
  && fn('boot_').indexOf('bootHy_') < fn('boot_').indexOf('accident-report')
  && /SUAppGate\.run\('hiyari'/.test(hb) && /AccHy\.startField\(\)/.test(hb)
  && !/startApp_|loadHome_|acc_list|readChains_|loadChains_|resRead_|saveMenuDue_|acc_get|acc_save/.test(hb));
t('現場の端末ではメニューの札の控え（acc_menu_due）を書かない（2026-12-18・CLAUDE.md §2-5）', /^\nfunction saveMenuDue_\(\)\{\n  if\(isField\(\)\) return;/.test(fn('saveMenuDue_')));
t('現場のログイン（hy_list の can_check が偽）ではヒヤリの確かめの欄を隠し、集計のヒヤリの欄は理由つきの「—」（2026-12-18）', (function () {
  const HY = fs.readFileSync(path.join(ROOT, 'accident-hy.js'), 'utf8'); const CALC = fs.readFileSync(path.join(ROOT, 'accident-report-calc.js'), 'utf8');
  return /if \(d\.can_check !== true \|\| d\.all !== true\) \{ st\.office = \{ state: 'field'/.test(HY) && /sec\.hidden = O\.state === 'field'/.test(HY)
    && (CALC.match(/事務所・管理者のログインで数えます/g) || []).length === 2;
})());
t('ヒヤリの画面では端末の用途が変わっても読み込み直さない（書きかけを捨てない）・事故報告書の画面では今までどおり', /ev\.key===DEVICE_KEY&&isField\(\)&&view!=='hy'&&view!=='hy-gate'/.test(JS)); }

console.log('2. 取り違えの守り');
const pick = fn('pickResident_');
t('入居者を選ぶたびに世代を上げ、応答は世代が同じ時だけ使う', /gen\+\+; var my=gen;/.test(pick) && (pick.match(/if\(my!==gen\) return;/g) || []).length >= 3);
t('入居者マスタの1人分は返ってきた番号が選んだ方と同じ時だけ使う', /if\(!s\|\|String\(s\.id\)!==r\.id\)\{ master=\{missing:true\}; return; \}/.test(pick));
t('報告の一覧は選んだ方の行だけを持つ', /String\(x\.resident_id\)===r\.id/.test(pick));
t('保存・取り消しの応答も世代を見る', /if\(my!==gen\) return false;/.test(fn('save_')) && /if\(my!==gen\) return;/.test(fn('cancelReport_')));
t('競合の読み直しは、選んでいる方・開いている報告と同じ行の時だけ', /String\(row\.resident_id\)!==String\(cur\.id\)\|\|String\(row\.id\)!==String\(draft\.id\)/.test(JS));

console.log('3. 保存済みの報告を入居者マスタで上書きしない');
t('報告を開く時は入居者マスタの値を入れない', fn('openReport_').length > 0 && !/fromResident/.test(fn('openReport_')));
t('入居者マスタから入れるのは、新しい報告と「入れ直す」の時だけ', (JS.match(/C\.fromResident\(/g) || []).length === 2 && /fromResident/.test(fn('newReport_')) && /a==='refill'[\s\S]{0,400}C\.fromResident\(/.test(JS));

console.log('4. 通信');
const rpcs = [...JS.matchAll(/rpc_\('([a-z_]+)'/g)].map((m) => m[1]);
t('共通 DB の関数は acc_list・acc_save・acc_cancel だけ', rpcs.length > 0 && rpcs.every((n) => ['acc_list', 'acc_save', 'acc_cancel'].indexOf(n) >= 0), [...new Set(rpcs)]);
t('入居者マスタは SUResRead で読み、Google へ回る時は断る', /window\.SUResRead\.call\(body,noGas,\{screen:'accident-report'\}\)/.test(JS) && !/script\.google\.com/.test(JS) && !/fetch\(/.test(JS));
t('入居者マスタの読み取りは名簿（getRoster）と1人分の基本の欄（getSection basic）だけ', (JS.match(/resRead_\(\{action:'([a-zA-Z]+)'/g) || []).sort().join() === ["resRead_({action:'getRoster'", "resRead_({action:'getSection'"].sort().join() && /section:'basic'/.test(JS));
t('保存の本文は計算の部品（toSave）で作る＝決まった8つの鍵', /body=C\.toSave\(draft,fac_\(\)\)/.test(JS) && /rpc_\('acc_save',\{p_row:body,p_rev:rev\}\)/.test(JS));

console.log('5. 端末に残す物・書いてはいけない物');
const sets = [...JS.matchAll(/lsSet\(([^,]+),/g)].map((m) => m[1]).filter((k) => k !== 'k');   // k は関数の定義の引数
/* 2026-12-06（本人指示）: 書く鍵を acc_pane だけから、acc_view（一覧か集計か）と acc_menu_due（メニューの札の控え）を足した3つちょうどに広げた。書く道は lsSet の1か所のまま */
t('端末に書くのは acc_pane・acc_view・acc_menu_due だけ（lsSet の1か所を通す）', sets.length > 0 && sets.every((k) => ['LS_PANE', 'LS_VIEW', 'C.MENU_DUE_KEY'].indexOf(k) >= 0)
  && ['LS_PANE', 'LS_VIEW', 'C.MENU_DUE_KEY'].every((k) => sets.indexOf(k) >= 0)
  && /LS_PANE='acc_pane', LS_VIEW='acc_view'/.test(JS) && (JS.match(/localStorage\.setItem/g) || []).length === 1, [...new Set(sets)]);
t('端末から消すのは acc_menu_due だけ（lsDel の1か所を通す）', (JS.match(/localStorage\.removeItem/g) || []).length === 1
  && [...JS.matchAll(/lsDel\(([^,)]+)\)/g)].map((m) => m[1]).filter((k) => k !== 'k').every((k) => k === 'C.MENU_DUE_KEY'));
t('acc_view は計算の部品の白リスト（pickView）を通して読む', /var v0=C\.pickView\(lsGet\(LS_VIEW\)\);/.test(JS) && (JS.match(/lsSet\(LS_VIEW,'([a-z]+)'\)/g) || []).every((x) => /'(home|stats|period)'/.test(x)));
t('console.log を書かない', !/console\.(log|info|debug)/.test(H));
t('service worker を入れない', !/serviceWorker/.test(H));
t('外の配信元のスクリプトを読まない', [...H.matchAll(/<script src="([^"]+)"/g)].every((m) => !/^https?:/.test(m[1])));
t('インラインのイベント属性を書かない', !/\son[a-z]+="/i.test(H.replace(/<script>[\s\S]*?<\/script>/g, '')));
t('CSP の指紋がある（node check/csp.mjs で一致を確かめる）', /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/.test(H));

console.log('6. 印刷');
t("SUPrint の 'accident'（A4 縦・余白 10mm）で刷る", /SUPrint\.define\('accident',\{label:'事故報告書',paper:'A4 portrait',margin:10,root:'#a-print'/.test(JS));
t('施設情報を待ってから刷る（facGate）', /window\.SUPrint\.facGate\(go,/.test(fn('print_')));
/* 2026-12-06: 月ごとの集計の紙（'accstats'）にはほかの帳票と同じ印を付ける。様式の紙（calc の paperHtml）と 'accident' には付けないまま */
t('様式の紙には右上の施設名・印刷日の印（data-su-print-head）を付けない（印は集計の紙の枠の1か所だけ）', !/data-su-print-head/.test(fs.readFileSync(path.join(ROOT, 'accident-report-calc.js'), 'utf8'))
  && (H.match(/data-su-print-head/g) || []).length === 1 && /function statsPrintHtml_\(\)\{[\s\S]{0,200}data-su-print-head="name date"/.test(JS)
  && !/data-su-print-head/.test(fn('definePrint_')) && !/data-su-print-head/.test(fn('print_')));
t('水色の枠は印刷でも白くしない（print-color-adjust: exact）', /\.ar-c\.ar-bl\{background:#DEEAF8; -webkit-print-color-adjust:exact; print-color-adjust:exact\}/.test(CSS) && /\.ar-red\{[^}]*print-color-adjust:exact/.test(CSS));
t('紙と印刷の CSS に zoom・transform を使わない（縮めるのは画面の見本の .pv だけ）', (function () {
  const paper = CSS.slice(CSS.indexOf('/* ═══ 紙'));
  return !/zoom|transform/.test(paper) && !/zoom/.test(CSS) && (CSS.match(/transform/g) || []).length === (CSS.match(/\.pv\{transform-origin|\.btn:active\{transform|#toast\{[^}]*transform|transform:none/g) || []).length;
})());
t('丸は文字を動かさない楕円（疑似要素を絶対配置）', /\.ar-o\{position:relative; display:inline-block/.test(CSS) && /\.ar-o\.ar-on::before\{content:''; position:absolute;[^}]*border:\.6mm solid #000; border-radius:50%/.test(CSS));
t('改ページはページの箱ごと・別紙は新しいページから', /\.ar-page \+ \.ar-page,\.ar-sheet2\{break-before:page/.test(CSS));
t('欄ごとの文字の大きさと別紙は、印刷の規則が当たった後（measure）で決める', /measure:function\(\)\{\s*var p=\$\('a-print'\); renderPaper_\(p\);/.test(JS) && /pagesOf:function\(\)\{ return printPages; \}/.test(JS));
t('保存していないまま印刷を押したら先に保存し、保存できなければ刷らない', /if\(!draft\.id\|\|isDirty_\(\)\)\{[\s\S]*?return save_\(\)\.then\(function\(ok\)\{ if\(ok\) gate\(\); \}\);/.test(fn('print_')));
t('印刷の紙は後始末で消す（氏名を DOM に残さない）', /after:function\(\)\{ var p=\$\('a-print'\); if\(p\) p\.innerHTML=''; printOn=false; \}/.test(JS));

t('紙の CSS は ar- の型だけを相手にする（入力画面の汎用の型の名前を紙の決まりに使わない）', (function () {
  const paper = CSS.slice(CSS.indexOf('/* ═══ 紙'), CSS.indexOf('#a-print{'));
  const sels = [...paper.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((x) => x && !/^@/.test(x));
  return sels.length > 20 && sels.every((sel) => (sel.match(/\.[a-zA-Z][\w-]*/g) || []).every((c) => /^\.ar-/.test(c)));
})());
t('入力画面の .row は紙の箱に当たらない（紙の箱は ar-row）', /^\.row\{/m.test(CSS) && !/class="ar-b row/.test(H));

console.log('6b. 取り消し・競合・大きく開く');
t('取り消しの応答は、送った報告を今も開いている時だけ画面を片づける', /var same=!!\(draft&&String\(draft\.id\)===String\(id\)\)/.test(fn('cancelReport_')) && /if\(same\)\{ newReport_\(\);/.test(fn('cancelReport_')));
t('取り消しの通信中は、開く・保存・写す・印刷を止める', /if\(cancelling&&\/\^\(pick\|open-recent\|home\|new\|open\|follow-nth\|follow-final\|save\|print/.test(JS) && /b\.disabled=loading\|\|saving\|\|cancelling/.test(JS));
t('方を開く・報告を開く・新しい報告・写す・一覧へ戻るで、競合の「読み直す」を外す', /clearConflict_\(\)/.test(fn('openReport_')) && /clearConflict_\(\)/.test(fn('newReport_')) && /clearConflict_\(\)/.test(fn('pickResident_')) && /clearConflict_\(\)/.test(fn('showHome_')) && /clearConflict_\(\); draft=C\.followUp/.test(JS));
t('「この報告を取り消す」は保存・印刷の帯に置かず、入力の末尾に離して置く', (function () {
  const bar = H.slice(H.indexOf('<div class="bar" id="a-bar">'), H.indexOf('<nav class="panes"'));
  const endI = H.indexOf('id="a-endzone"'), formI = H.indexOf('<div class="form" id="a-form">');
  return bar.indexOf('cancel-report') < 0 && endI > formI && /<button type="button" class="btn warn-line" data-act="cancel-report" id="a-cancel">/.test(H);
})());
t('紙を大きく開く窓（Esc・閉じるで閉じる）', /data-act="big-open"/.test(H) && /<div class="big" id="a-big" role="dialog" aria-modal="true"/.test(H) && /ev\.key==='Escape'&&bigOpen/.test(JS) && /a==='big-close'\) return closeBig_\(\)/.test(JS));
t('紙の上の丸を押す所は見た目より広い（画面の見本だけ）', /\.pv \.ar-o::after\{content:''; position:absolute;/.test(CSS));
t('死亡年月日の入力は「死亡」を選んだ時だけ出す', /<div data-other-of="severity:death" hidden>'\+date_\('deathDate'/.test(JS));

console.log('7. 見出し・共通の部品');
t('見出しに「← メニュー」と役割の札の場所', /<header class="hdr su-shell-hdr">\s*<a class="hdr-btn" href="index\.html">← メニュー<\/a>\s*<h1>事故報告書<\/h1>[\s\S]*<span class="su-shell-role" hidden><\/span>/.test(H));
t('su-shell.js の使い方の表に事故報告書', /'accident-report\.html': 'accident-report'/.test(SHELL));
t('不具合を報告（su-report.js）を </body> の直前に置く', /<script defer src="su-report\.js\?v=[^"]+" data-tool="事故報告書"><\/script>\s*<\/body>/.test(H));
t('見た目の共通の型（su-theme.css）を当てる', /<html lang="ja" data-su-theme>/.test(H) && /su-theme\.css\?v=/.test(H));
t('保存していない変更は離れる前に確かめる（beforeunload・別の方・一覧へ・新しい報告）', /window\.addEventListener\('beforeunload'/.test(JS) && (JS.match(/保存していない書きかけがあります/g) || []).length >= 3);
t('innerHTML へ入れる値は esc を通す（紙は計算の部品の中で esc）', !/innerHTML=[^;]*\+\s*r\.(name|room|resident_name)\b/.test(JS));
t('事業所のチップの名前は保存した時の写しがあれば写し（紙と同じ officeLabels・反証レビュー 2026-11-28）', /nm=g==='offices'\?C\.officeLabels\(draft&&draft\.data,f\)/.test(JS) && /lb=nm\[C\.OFFICE_KINDS\.indexOf\(o\.id\)\]/.test(JS));
t('入居者マスタから入れ直した時はチップの名前も今の写しに合わせる', /fromResident\(draft\.data,master,fac_\(\),today_\(\)\)\); touched=\{\};\s*relabelOffices_\(\)/.test(JS) && /function relabelOffices_\(\)\{[\s\S]*?C\.officeLabels\(draft&&draft\.data,fac_\(\)\)[\s\S]*?textContent=/.test(JS));
t('施設情報は section の accidentReport と一緒に calc へ渡す', /C\.facOf\(F\?F\.get\(\):null,\(F&&typeof F\.section==='function'\)\?F\.section\('accidentReport'\):null\)/.test(JS));

console.log('控えのファイル（.txt）から入れる（2026-12-05）');
{
  const i = JS.indexOf("getElementById('a-imp')"); const blk = i < 0 ? '' : JS.slice(i - 400, i + 4000);
  t('ファイルの入力と残りの欄は画面にある・ファイルは .txt だけ', /<input type="file" id="a-imp" accept="\.txt,text\/plain" hidden/.test(H) && /id="a-imp-text"/.test(H));
  t('読み取りは calc の parseImport・入れるのは applyImport（欄の定義を画面に置かない）', /C\.parseImport\(/.test(JS) && /C\.applyImport\(/.test(JS) && /C\.importOverwrites\(/.test(JS));
  t('上書きになる時は先に確かめる', /C\.importOverwrites\([\s\S]{0,300}confirm_\(/.test(JS));
  t('入れた後に自分で保存しない（確かめてから保存してもらう）', /確かめてから保存してください/.test(JS) && !/applyImport\([\s\S]{0,800}save_\(/.test(JS));
  t('残りの文は textContent で出す（innerHTML に入れない）', /a-imp-text'\)\.textContent=/.test(JS) || /impText\.textContent=/.test(JS));
  t('読み取った中身を端末・外へ送らない（lsSet・fetch・rpc_ を使わない）', !/lsSet\(|fetch\(|rpc_\(/.test(blk));
  t('控えで発生日が変わる時も年齢を数え直す（日付の欄・「今」と同じ道）', /ageAfterDateChange\([^;]*[(,]fields\.occurDate[\s\S]{0,40}today_\(\)\);\s*\}\s*draft\.data=C\.applyImport\(/.test(JS));
  t('別の方を開いた時・入居者を選ぶ前に戻った時は、控えの残りの文を消す（読み込み中に前の方の文を見せない）', /function showHome_\(\)\{[\s\S]{0,300}clearImpRest_\(\)/.test(JS) && /closeBig_\(\); clearImpRest_\(\); cur=r;/.test(JS));
  t('控えから日付だけが入る時は importTimeReset を通し、空にする時・分も上書きの確かめと入れる組に使う', /C\.importTimeReset\(draft\.data,r\.fields\)/.test(JS) && /C\.importOverwrites\(draft\.data,fields\)/.test(JS) && /C\.applyImport\(draft\.data,fields\)/.test(JS));
  t('大きすぎる・UTF-8 でないファイルは入れずに知らせる', /160000/.test(JS) && /\\uFFFD|�/.test(JS));
}

console.log('9. 提出の期限の見張りと月ごとの集計（2026-12-06）');
{
  const rc = fn('readChains_');
  const sel = (JS.match(/var ACC_SEL='([^']+)';/) || [])[1] || '';
  t('表は acc_reports を読むだけ（insert・update・delete・upsert を使わない）', /db_\(\)\.from\('acc_reports'\)\.select\(ACC_SEL\)/.test(rc) && !/\.(insert|update|delete|upsert)\(/.test(JS.replace(/classList\.(add|remove)/g, '')) && (JS.match(/\.from\(/g) || []).length === 1);
  /* 2026-12-07（本人指示）: 再発防止策の実施の記録（measures）を足して6つ。策の文と担当は一覧の画面の行にだけ使う（控え・集計に出さないことは calc の試験の 15） */
  /* 2026-12-13: 市への報告が要るかを決める severity・consult・diag・deathDate の4つを足した（選択肢と日付だけ・自由記述は読まない） */
  /* 2026-12-16（本人指示）: 出し遅れを数えるため、市へ出した日 sentOn を足して11（方法・受付の控えは読まない） */
  t('select は data 全体を取らない（data の11の鍵 kind・place・careLevel・occurHour・sent・sentOn・measures・severity・consult・diag・deathDate だけ・自由記述は読まない）', sel !== '' && !/(^|,)\s*data\s*(,|$)/.test(sel) && !/\*/.test(sel)
    && (sel.match(/data->/g) || []).length === 11 && ['kind:data->kind', 'place:data->place', 'careLevel:data->careLevel', 'occurHour:data->occurHour', 'sent:data->sent', 'sentOn:data->sentOn', 'measures:data->measures',
      'severity:data->severity', 'consult:data->consult', 'diag:data->diag', 'deathDate:data->deathDate'].every((k) => sel.indexOf(k) >= 0)
    && !/data->(sentHow|sentNote|detail|special|response|status|cause|prevention|note|followup|name|severityOther|kindOther|placeOther|diagName|hospName)/.test(sel), sel);
  /* 構造の検品 2026-12-06 の 1・4: 取り消した行も cancelled_at つきで読み（鎖をつなぐため・数えるのは calc）、1000件ずつ・5000件まで */
  t('取り消した報告も cancelled_at つきで読む（読み取りでは絞らない）', /(^|,)cancelled_at(,|$)/.test(sel) && !/cancelled_at/.test(rc.replace(/select\(ACC_SEL\)/, '')) && !/\.is\(/.test(rc));
  t('1000件ずつ読み（id を2つ目の並びにして頁の境目で抜けない）、1000件未満で止め、5000件で止めて capped', /var ACC_CAP=5000, ACC_PAGE=1000;/.test(JS)
    && /\.order\('occurred_on',\{ascending:false,nullsFirst:false\}\)\.order\('id',\{ascending:true\}\)\.range\(from,from\+ACC_PAGE-1\)/.test(rc)
    && /if\(r\.data\.length<ACC_PAGE\) return \{rows:rows,capped:false\};/.test(rc) && /if\(rows\.length>=ACC_CAP\) return \{rows:rows\.slice\(0,ACC_CAP\),capped:true\};/.test(rc)
    && /return page\(from\+ACC_PAGE\);/.test(rc) && !/\.limit\(/.test(rc));
  const lh = fn('loadHome_'), lc = fn('loadChains_'), ac = fn('applyChains_');
  /* 構造の検品 2026-12-06 の 3: 期限の材料は一覧の Promise.all から外して別に走らせる */
  t('期限の材料は一覧・名簿を待たずに別に走らせる（Promise.all に入れない）', /loadChains_\(false\);\s*(\/\*[^*]*\*\/\s*try\{ if\(window\.AccHy\) window\.AccHy\.loadOffice\(\); \}catch\(e\)\{ note_\('ヒヤリの確かめ',e\); \}\s*)?return Promise\.all\(\[pList[\s\S]*pRos[^\]]*\]\)/.test(lh) && !/readChains_|pChain/.test(lh));
  t('読み取りは世代と読み直しの番号で捨て、読めなくても保存の状態（dbState）を変えない', /var my=gen, seq=\+\+chainSeq;/.test(lc) && (lc.match(/if\(my!==gen\|\|seq!==chainSeq\) return;/g) || []).length === 2
    && !/dbState=/.test(lc) && /chainRead='ng'; chainRows=\[\]; chainCapped=false;/.test(lc) && /chainRows=res\.rows; chainCapped=res\.capped; chainRead='ok';/.test(lc));
  t('保存・取り消しの後の読み直し（keep）は、読めない時に前の材料のまま', /if\(keep&&chainRead==='ok'\) return;/.test(lc) && /loadChains_\(true\);/.test(fn('refreshRecent_')));
  t('一覧が1件以上あるのに表が0件の時は読めていないとみなす（仮置き）・一覧と表のどちらが先に届いても当たる', /if\(st==='ok'&&chainRows\.length===0\)\{/.test(ac) && /if\(dbState==='loading'\) st='loading';/.test(ac)
    && /else if\(dbState==='ok'&&recent\.length>0&&!chainPending\)\{ st='ng';/.test(ac) && /chainPending=true;/.test(lc) && (lc.match(/return;\s*chainPending=false;/g) || []).length === 2 && /chainState=st;/.test(ac) && /applyChains_\(\);/.test(lh) && (lc.match(/applyChains_\(\);/g) || []).length >= 2);
  t('メニューの札は一覧が読めた後・表の読み直しが返った後だけ書く（0件の守りの前に空の札を書かない）', /if\(dbState==='ok'&&!chainPending\) saveMenuDue_\(\);/.test(ac) && !/saveMenuDue_\(/.test(lh) && !/saveMenuDue_\(/.test(fn('refreshRecent_')));
  /* 構造の検品 2026-12-06 の 5 */
  t('一覧の読み直しは番号を振り、いちばん新しい応答だけ使い、0件の守りを当て直す', /var my=gen, seq=\+\+listSeq;/.test(fn('refreshRecent_')) && /if\(my!==gen\|\|seq!==listSeq\|\|!d\|\|d\.ok!==true\) return;[^\n]*applyChains_\(\);/.test(fn('refreshRecent_'))
    && /var lseq=\+\+listSeq;/.test(lh) && /if\(my!==gen\|\|lseq!==listSeq\) return;/.test(lh));
  t('上限に当たった時は集計（画面と紙）の注記に古い分を数えていないと出す', /function statsOpts_\(\)\{ return \{cap:chainCapped\?ACC_CAP:0(,today:today_\(\))?(,dl:dlInfo)?(,hy:window\.AccHy\?window\.AccHy\.officeData\(\):\{state:'ng'\})?\}; \}/.test(JS)
    && /C\.monthStats\(chains,statsYm,statsOpts_\(\)\)/.test(fn('paintStats_')) && /C\.monthStats\(chains,statsYm,statsOpts_\(\)\)/.test(fn('statsPrintHtml_')));
  const pd = fn('paintDue_');
  t('期限の欄: 期限が無い時・読めない時・0件の文', /施設情報に事故報告の期限が書かれていないため、期限は見ていません。/.test(pd) && /期限を数えられませんでした。読み直してください。/.test(pd) && /期限の近い報告はありません。/.test(pd));
  /* 構造の検品 2026-12-06 の 6・8・2・9・10 */
  t('施設情報が読めない時は「施設情報を読めないため、期限を数えられません」を先に出す', /if\(!facOk_\(\)\) h='<p class="due-ng">施設情報を読めないため、期限を数えられません。/.test(pd) && pd.indexOf('facOk_()') < pd.indexOf('!dlInfo')
    && /F\.ready\(\)/.test(fn('facOk_')));
  t('期限の欄と集計の断りの横に「読み直す」（期限の材料だけ読み直す・ボタンの型 btn＝44px 以上）', /期限を数えられませんでした。読み直してください。<\/p><button type="button" class="btn sm" data-act="due-reload">読み直す<\/button>/.test(pd)
    && /集計できません。読み直してください。<\/p><button type="button" class="btn sm" data-act="due-reload">読み直す<\/button>/.test(fn('paintStats_'))
    && /if\(a==='due-reload'\) return loadChains_\(false\);/.test(JS) && /\.btn\{[^}]*min-height:44px/.test(H) && !/\.btn\.sm\{[^}]*min-height/.test(H));
  t('発生日の無い事故は「発生日なし・期限を数えられません」', /w\.noDate\?'発生日なし・期限を数えられません'/.test(pd) && /w\.noDate\?'発生日なし'/.test(pd) && /w\.noDate\?'発生日なし'/.test(fn('watchTag_')));
  t('期限の欄の行は、名簿にも最近の一覧にも無い方でも鎖の方の番号と名前で開く', /watch\.concat\(chains\)\.forEach\(function\(v\)\{ if\(!r&&v&&String\(v\.resident_id\)!==''&&String\(v\.resident_id\)===String\(id\)\) r=\{id:String\(v\.resident_id\),name:String\(v\.resident_name\|\|''\),room:''\}; \}\); \}/.test(fn('pickResident_')));
  t('集計から一覧へ戻る時は読み込みをやり直さない（書く画面から戻る時は今までどおり）', /if\(a==='home'&&sub==='stats'\)\{ showHome_\(\); setMsg\('a-msg',''\); return; \}/.test(JS)
    && /if\(a==='home'\)\{ var back=function\(\)\{ gen\+\+; showHome_\(\); setMsg\('a-msg',''\); loadHome_\(\); \};/.test(JS));
  /* 反証レビュー 2026-12-06: 「この報告を市へ出した」の印（data.sent）。保存しただけでは出したことにしない */
  t('上の段に「この報告を市へ出した」のチェック（44px 以上・data-k を付けない・提出日の隣）', /<label class="sent" for="a-sent"><input type="checkbox" id="a-sent"><span>この報告を市へ出した<\/span><\/label>/.test(H)
    && H.indexOf('id="a-sent"') > H.indexOf('id="a-submit"') && H.indexOf('id="a-sent"') < H.indexOf('data-act="save"') && /\.bar \.sent\{[^}]*min-height:44px/.test(H) && !/id="a-sent"[^>]*data-k/.test(H));
  t('チェックは change で data.sent に真偽を入れ（付けた時は出した日に今日・外した時は出した記録を空に）、描き直しで映す', /if\(!t\|\|t\.id!=='a-sent'\|\|view!=='app'\|\|!draft\) return;\s*draft\.data\.sent=t\.checked===true;[\s\S]{0,500}?changed_\(\);/.test(JS)
    && /var sn=\$\('a-sent'\); if\(sn&&sn\.checked!==\(d\.sent===true\)\) sn\.checked=d\.sent===true;/.test(fn('syncForm_')));
  t('期限の欄の行は「最近の事故報告書」と同じ動き（open-recent でいちばん新しい報告を開く）', /data-act="open-recent" data-rid="'\+esc\(w\.resident_id\)\+'" data-aid="'\+esc\(w\.latestId\)\+'"/.test(pd));
  t('期限の欄の決まりの行と出典のリンク（新しいタブ・noopener noreferrer・URL は esc）', /発生日の翌日から数えて/.test(pd) && /日数が施設情報に無いため、まだの件数だけ出します/.test(pd)
    && /<a href="'\+esc\(dlInfo\.sourceUrl\)\+'" target="_blank" rel="noopener noreferrer">出典<\/a>/.test(pd));
  t('期限の欄は「最近の事故報告書」の上', H.indexOf('id="a-due"') > 0 && H.indexOf('id="a-due"') < H.indexOf('id="a-recent"'));
  t('最近の事故報告書の行にも見張りの札（esc を通す）', /watchTag_\(wOf\[String\(r\.id\)\]\)/.test(fn('paintHome_')) && /esc\(stageLabel_\(w\)\+' '\+/.test(fn('watchTag_')));
  const sm = fn('saveMenuDue_');
  /* 2026-12-07（本人指示）: 再発防止策は施設情報の期限に関わらず数えるので、消すのは「期限が無く、策の日付も無い」時だけにした（前は期限が無ければ消していた） */
  t('メニューの札: 期限が施設情報に無く、策の日付も無い時は acc_menu_due を消す（読めた後だけ）', /if\(!dlInfo&&!C\.menuDueHas\(v\)\)\{ if\(lsGet\(C\.MENU_DUE_KEY\)!==null\) lsDel\(C\.MENU_DUE_KEY\); return; \}/.test(sm)
    && sm.indexOf("if(chainState!=='ok') return;") < sm.indexOf('lsDel('));
  t('メニューの札: 読めた時だけ・同じ値なら書かない・施設情報が読めていない時は触らない・策の日付を足す', /if\(chainState!=='ok'\) return;/.test(sm) && /if\(lsGet\(C\.MENU_DUE_KEY\)!==v\) lsSet\(C\.MENU_DUE_KEY,v\);/.test(sm) && /F\.ready\(\)\) return;/.test(sm)
    && /var v=C\.menuDue\(dlInfo\?watch:\[\],today_\(\),chains,dlInfo,\{cap:chainCapped\?ACC_CAP:0\}\)/.test(sm));
  /* 再発防止策の実施の記録（2026-12-07 本人指示） */
  const pm = fn('paintMeasures_');
  t('策の入力欄は data-k を使わない（様式の欄の流れに混ぜない）・紙には出さない', /data-m="'\+i\+'" data-mk="'\+k\+'"/.test(fn('msField_')) && !/data-k=/.test(fn('msField_')) && /@media print\{ \.ms-box\{display:none!important\} \}/.test(H));
  t('策は最終報告の時だけ書く・描き直すのは区分か数が変わった時だけ', /var fin=draft\.report_kind==='final'/.test(pm) && /if\(box\.getAttribute\('data-sig'\)!==sig\)/.test(pm) && /if\(a==='m-add'\)\{ if\(!draft\|\|draft\.report_kind!=='final'\) return;/.test(JS));
  t('策の値は esc を通さず value に入れる（innerHTML に策の文を入れない）', !/m\[k\]|m\.text/.test(pm.slice(0, pm.indexOf('box.innerHTML=h'))) && /el\.value!==v\) el\.value=v;/.test(pm));
  t('中身のある策を消す時は確かめる', /if\(has\) return confirm_\(/.test(JS));
  t('一覧の画面に策の期限切れ・見直しの時期の行（押すと最終報告を開く・esc を通す）', /box\.innerHTML=h\+measuresHtml_\(\)\+effectHtml_\(\);/.test(fn('paintDue_')) && /data-act="open-recent" data-rid="'\+esc\(w\.resident_id\)\+'" data-aid="'\+esc\(w\.latestId\)\+'"/.test(fn('measuresHtml_'))
    && /esc\('策：'\+/.test(fn('measuresHtml_')) && /mwatch=chainState==='ok'\?C\.measureWatch\(chains,t\):\[\];/.test(fn('takeChains_')));
  t('策の効き目の見直す策（2026-12-18）: 減らなかった策だけを上限つきで数え、判定の月ごとに一覧（押すと最終報告を開く・esc を通す・ヒヤリは数えないと書く）',
    /meff=chainState==='ok'\?C\.measureEffect\(chains,t,\{cap:chainCapped\?ACC_CAP:0\}\)\.filter\(function\(x\)\{ return x\.review; \}\):\[\];/.test(fn('takeChains_'))
    && /data-act="open-recent" data-rid="'\+esc\(x\.resident_id\)\+'" data-aid="'\+esc\(x\.latestId\)\+'"/.test(fn('effectHtml_'))
    && /事故防止委員会の議題の候補/.test(fn('effectHtml_')) && /ヒヤリハットは入居者を記録しないため数えていません/.test(fn('effectHtml_'))
    && /esc\('策：'\+/.test(fn('effectHtml_')) && !/innerHTML=[^;]*x\.(text|owner|resident_name)[^;]*;/.test(fn('effectHtml_').replace(/esc\([^)]*\)/g, '')));
  t('策を数えられない時、上に「読み直す」が無い（施設情報なし・期限なし）なら策の欄にも「読み直す」を出す（反証レビュー 2026-12-07）', /\(facOk_\(\)&&dlInfo\)\?/.test(fn('measuresHtml_')) && /data-act="due-reload"/.test(fn('measuresHtml_')));
  t('保存の確かめに今日を渡す（今日より後の実施した日・見直した日を止める）', /C\.checkReport\(draft,today_\(\)\)/.test(H));
  t('狭い幅では策の行も1列に戻す', /\.due-list \.wl, \.due-list \.mt\{grid-column:1\}/.test(H));
  t('集計に今日を渡す（策の実施率）', /today:today_\(\)/.test(fn('statsOpts_')));
  t('集計の画面: 一覧と書く画面を隠し、見出しの「事故報告書の一覧へ」で戻る', /\$\('a-home'\)\.hidden=true; \$\('a-work'\)\.hidden=true; \$\('a-stats'\)\.hidden=false; \$\('a-home-btn'\)\.hidden=false;/.test(fn('showStats_'))
    && /\$\('a-stats'\)\.hidden=true;/.test(fn('showHome_')) && /\$\('a-stats'\)\.hidden=true;/.test(fn('pickResident_')));
  t('集計の画面: 月の選び（input type=month・前の月・次の月）・既定は前の月・表は calc の statsHtml', /<input type="month" id="a-stats-ym"/.test(H) && /data-act="stats-prev">← 前の月</.test(H) && /data-act="stats-next">次の月 →</.test(H)
    && /statsYm=C\.addMonths\(today_\(\)\.slice\(0,7\),-1\)/.test(fn('showStats_')) && /body\.innerHTML=C\.statsHtml\(C\.monthStats\(chains,statsYm,statsOpts_\(\)\)\)/.test(fn('paintStats_')));
  t('月ごとの集計（委員会の資料）のボタンは入居者を選ぶ前の画面に置く', (function () { const i = H.indexOf('data-act="stats">月ごとの集計（委員会の資料）'); return i > H.indexOf('id="a-home"') && i < H.indexOf('id="a-work"'); })());
  const dps = fn('definePrintStats_');
  t("集計の紙は SUPrint の 'accstats'（A4 縦）・別の枠 #a-stats-print・後始末で空にする", /SUPrint\.define\('accstats',\{label:'事故の集計',paper:'A4 portrait',margin:10,root:'#a-stats-print'/.test(dps)
    && /after:function\(\)\{ var p=\$\('a-stats-print'\); if\(p\) p\.innerHTML=''; statsPrintOn=false; \}/.test(dps) && /<div id="a-stats-print"><\/div>/.test(H));
  t("集計の紙の when は集計の旗と集計の画面だけ・様式の紙の when は集計の旗を見ない（互いに動かない）", /when:function\(\)\{ return statsPrintOn&&view==='app'&&sub==='stats'; \}/.test(dps)
    && /when:function\(\)\{ return printOn&&view==='app'; \}/.test(fn('definePrint_')) && !/statsPrintOn/.test(fn('definePrint_')) && !/printOn=true/.test(fn('statsPrint_')) && !/statsPrintOn=true/.test(fn('print_')));
  t('集計の印刷は施設情報を待つ（facGate）', /window\.SUPrint\.facGate\(go,/.test(fn('statsPrint_')));
  t('集計の紙の CSS は印刷の時だけ出す（ふだんは隠す）', /#a-stats-print\{display:none\}/.test(H) && /body\.su-print-accstats #a-stats-print\{display:block/.test(H));
  t('再読み込みで集計の画面に戻る（acc_view が stats の時だけ）・URL の入居者が先', /if\(v0==='stats'\) showStats_\(\);/.test(fn('startApp_')) && /openFromUrl_\(\)/.test(fn('startApp_')));
}

/* 2026-12-09（本人指示）: 期間を選んで事故・ヒヤリの件数・種類・時間帯・場所・策の実施率・前の期間との比べを A4 1〜2枚に刷る */
{
  const ps = fn('paintStats_'), sp = fn('setStatsMode_'), pp = fn('perPick_'), sph = fn('statsPrintHtml_');
  t('期間のまとめ: まとめ方の切り替え（1か月ごと／期間を選ぶ・aria-pressed）と開始月・終了月の入力（ラベル付き）・直近3・6・12か月', /data-act="stats-mode" data-mode="month" aria-pressed="true">1か月ごと</.test(H)
    && /data-act="stats-mode" data-mode="period" aria-pressed="false">期間を選ぶ</.test(H) && /<label class="per-l" for="a-per-from">開始月<\/label><input type="month" id="a-per-from"/.test(H)
    && /<label class="per-l" for="a-per-to">終了月<\/label><input type="month" id="a-per-to"/.test(H) && ['3', '6', '12'].every((n) => H.indexOf('data-act="per-n" data-n="' + n + '">直近' + n + 'か月') >= 0));
  t('期間のまとめ: 表は calc の periodHtml（月ごとの集計の道は今のまま）・印刷のボタンは期間が選べない時に止める', /if\(per\)\{ body\.innerHTML=C\.periodHtml\(C\.periodStats\(chains,perFrom,perTo,statsOpts_\(\)\)\); return; \}/.test(ps)
    && /body\.innerHTML=C\.statsHtml\(C\.monthStats\(chains,statsYm,statsOpts_\(\)\)\)/.test(ps) && /pb\.disabled=chainState!=='ok'\|\|\(per&&!C\.periodOf\(perFrom,perTo\)\)/.test(ps)
    && ps.indexOf("if(chainState==='loading')") < ps.indexOf('if(per){'));
  t('期間のまとめ: 紙も同じ枠（accstats・施設名と印刷日の印は1か所のまま）で、まとめ方で表を選ぶ', /statsMode==='period'\?C\.periodHtml\(C\.periodStats\(chains,perFrom,perTo,statsOpts_\(\)\)\):C\.statsHtml\(C\.monthStats\(chains,statsYm,statsOpts_\(\)\)\)/.test(sph)
    && (H.match(/data-su-print-head/g) || []).length === 1 && /if\(statsMode==='period'&&!C\.periodOf\(perFrom,perTo\)\)\{ toast\(/.test(fn('statsPrint_')));
  t('期間のまとめ: 再読み込みで戻る（acc_view の period だけ・期間は端末に残さない）', /else if\(v0==='period'\)\{ statsMode='period'; showStats_\(\); \}/.test(fn('startApp_'))
    && /if\(statsMode==='period'\) lsSet\(LS_VIEW,'period'\); else lsSet\(LS_VIEW,'stats'\);/.test(sp) && !/lsSet\([^)]*per(From|To)/.test(JS)
    && (JS.match(/lsSet\(LS_VIEW,[^)]*\)/g) || []).every((x) => /^lsSet\(LS_VIEW,'(home|stats|period)'\)$/.test(x)));
  t('期間のまとめ: 切り替えは集計の画面の時だけ・期間の既定は前の月までの3か月', /if\(view!=='app'\|\|sub!=='stats'\) return;/.test(sp) && /if\(!C\.periodOf\(perFrom,perTo\)\) perLast_\(3\);/.test(fn('showStats_'))
    && /var to=C\.addMonths\(today_\(\)\.slice\(0,7\),-1\)/.test(fn('perLast_')));
  /* 開始月・終了月を選んだ時の動きを、画面の関数そのもので確かめる */
  const run = (f0, t0, which, v) => { const ctx = { perFrom: f0, perTo: t0, C: require(path.join(ROOT, 'accident-report-calc.js')) }; const r = new Function('C', 'perFrom', 'perTo', pp + '; var ok=perPick_(arguments[3],arguments[4]); return [ok,perFrom,perTo];'); return r(ctx.C, f0, t0, which, v); };
  t('開始月・終了月: 逆になれば相手をそろえる・12か月を超えれば相手を寄せる・形の違う値は変えない', (function () {
    const a = run('2026-01', '2026-03', 'from', '2026-05'), b = run('2026-01', '2026-03', 'to', '2025-11'), c = run('2026-01', '2026-03', 'to', '2027-06'), d = run('2026-01', '2026-03', 'from', '2026-1');
    return a[1] === '2026-05' && a[2] === '2026-05' && b[1] === '2025-11' && b[2] === '2025-11' && c[1] === '2026-07' && c[2] === '2027-06' && d[0] === false && d[1] === '2026-01' && d[2] === '2026-03';
  })());
  t('一覧へ戻ると、次の「月ごとの集計」は月ごとの集計で開く', /statsMode='month';/.test(fn('showHome_')));
  t('期間のまとめの画面の型（ap-）は画面だけ・紙は #a-stats-print の中で別に決める（.as-hy の改ページは使わない）', /#a-stats-print \.ap-t\{width:100%; margin:0; min-width:0; table-layout:fixed\}/.test(H) && /@media \(max-width:700px\)\{\n  \.ap-wrap\{overflow-x:auto\}/.test(H) && /\n\.ap-key\{/.test(H));
}

/* 市への報告の下書き（2026-12-13・本人指示） */
console.log('\n10. 市への報告の下書き（2026-12-13）');
{
  const pc = fn('paintCity_'), dx = fn('docx_');
  t('下書きの欄は入力の画面の上に置き、印刷には出さない', /<section class="city" id="a-city"/.test(H) && /@media print\{ \.city\{display:none\} \}/.test(H));
  t('判定・様式の版・まだの欄は calc の cityNeed・formOf・formLine・cityMissing から出す（値は esc を通す）', /C\.cityNeed\(draft\.data\)/.test(pc) && /C\.formOf\(facAr_\(\),today_\(\)\)/.test(pc) && /C\.cityMissing\(draft\.data\)/.test(pc)
    && !/innerHTML=[^;]*\+(?!esc\()[a-z]+\.(reasons|text|sourceUrl)/.test(pc) && /esc\(fo\.sourceUrl\)/.test(pc));
  t('出典は新しいタブで開き、開いた先に元の画面を触らせない', /target="_blank" rel="noopener noreferrer">出典（市の公開の頁）/.test(pc));
  t('まだの欄は入力のたびに描き直す（paintMissing_ から呼ぶ）', /paintCity_\(\);/.test(fn('paintMissing_')));
  t('Word の書き出し: 保存していなければ先に保存・保存できない時は書き出さない・施設情報の門を通る', /if\(!draft\.id\|\|isDirty_\(\)\)/.test(dx) && /save_\(\)\.then\(function\(ok\)\{ if\(ok\) gate\(\); \}\)/.test(dx) && /facGate\(go,/.test(dx));
  t('Word の書き出し: 端末に残さず送らない（localStorage・fetch・sessionStorage を使わない・Blob の URL は後で捨てる）', !/localStorage|sessionStorage|fetch\(|lsSet\(|rpc_\(/.test(dx) && /URL\.revokeObjectURL\(url\)/.test(dx) && /C\.docxName\(m\)/.test(dx));
  t('Word の書き出し: 外部の AI へ送らない（su-ai を呼ばない）', !/su-ai|SUAi|ai_call|functions\/v1/.test(dx + pc));
  t('ZIP の部品 su-export.js を読み、版は全画面で1種類', (function () {
    const v = (H.match(/su-export\.js\?v=([^"]+)"/) || [])[1], a = (fs.readFileSync(path.join(ROOT, 'accounts.html'), 'utf8').match(/su-export\.js\?v=([^"]+)"/g) || []);
    return !!v && a.length === 2 && a.every((x) => x.indexOf(v) >= 0);
  })());
  t('見張りの一覧の行に「市への報告が要る」の札（calc の city）', /w\.city\?'<span class="tag tcity">市への報告が要る<\/span>'/.test(fn('paintDue_')));
  t('書き出す前に報告が替わった・保存の後に書き換えた時は書き出さない（押した時の下書きと同じで、保存済みで、変更が無い時だけ）', /var d0=draft;/.test(dx) && /if\(draft!==d0\|\|!draft\.id\|\|isDirty_\(\)\)\{ toast\(/.test(dx) && dx.indexOf('draft!==d0') < dx.indexOf('C.docxFiles('));
  t('一覧の札は下書きの欄の見た目（.city）と別の名前（tcity）', /\.tag\.tcity\{/.test(H) && !/class="tag city"/.test(H));
  t('ボタン: Word で書き出す・PDF は印刷の画面（同じ print_）', /data-act="docx" id="a-docx">Word で書き出す（下書き）</.test(H) && /data-act="print">PDF にする（印刷の画面で「PDFに保存」）</.test(H) && /if\(a==='docx'\) return docx_\(\);/.test(H));
}

console.log('11. 市へ出した記録と出し遅れ（2026-12-16 本人指示）');
{
  const box = (H.match(/<div class="sent-rec" id="a-sent-rec" hidden>[\s\S]*?<\/p>\s*<\/div>\s*<div class="acts">/) || [''])[0];
  t('出した日・方法・受付の控えの欄は「この報告を市へ出した」のすぐ後・初めは隠す・ラベル付き', box !== ''
    && /<label class="lb" for="a-sent-on">市へ出した日<\/label>/.test(box) && /<label class="lb" for="a-sent-how">出した方法<\/label>/.test(box)
    && /<label class="lb" for="a-sent-note">受付の控え（受付番号や受けた担当の名前）<\/label>/.test(box) && /id="a-sent-note" maxlength="60"/.test(box) && /data-act="today-sent"/.test(box));
  t('欄は様式の流れに混ぜない（data-k を使わない）・隠した時は必ず隠れる', !/data-k=/.test(box) && /\.bar \.sent-rec\[hidden\]\{display:none\}/.test(CSS));
  const ps = fn('paintSentRec_');
  t('描き直し: 印が付いた時だけ見せ、方法の選択肢は calc の SENT_HOW から作り、値は value に入れる（innerHTML を使わない）', /box\.hidden=d\.sent!==true;/.test(ps)
    && /C\.SENT_HOW\.forEach/.test(ps) && /textContent=o\.label/.test(ps) && !/innerHTML/.test(ps) && /paintSentRec_\(d\);/.test(JS));
  t('印を付けた時、出した日が無ければ今日を入れる・外した時は3つの欄を空にする', /if\(draft\.data\.sent&&!C\.isIso\(draft\.data\.sentOn\)\) draft\.data\.sentOn=today_\(\);/.test(JS)
    && /if\(!draft\.data\.sent\)\{ draft\.data\.sentOn=''; draft\.data\.sentHow=''; draft\.data\.sentNote=''; \}/.test(JS));
  t('印刷の時は出した記録の欄を隠す', /@media print\{ #a-sent-rec\{display:none!important\} \}/.test(H));
  t('入力: 出した日・方法は change、受付の控えは input で data に入れる（方法は知っている値だけ・控えは60字まで）', /if\(t\.id==='a-sent-on'\)\{ draft\.data\.sentOn=t\.value\|\|''; changed_\(\); \}/.test(JS)
    && /draft\.data\.sentHow=C\.sentHowLabel\(t\.value\)\?t\.value:'';/.test(JS) && /if\(t\.id==='a-sent-note'\)\{ draft\.data\.sentNote=String\(t\.value\|\|''\)\.slice\(0,C\.SENT_NOTE_MAX\);/.test(JS)
    && /if\(a==='today-sent'\)\{ if\(!draft\) return; draft\.data\.sentOn=today_\(\); changed_\(\); return; \}/.test(JS));
  t('期限の材料は出した日（sentOn）を読み、方法・受付の控えは読まない', /sentOn:data->sentOn/.test(JS) && !/data->sentHow|data->sentNote/.test(JS));
  t('期間のまとめに施設情報の期限を渡す・メニューの控えに期限を渡す', /function statsOpts_\(\)\{ return \{[^}]*dl:dlInfo/.test(JS) && /C\.menuDue\(dlInfo\?watch:\[\],today_\(\),chains,dlInfo,\{cap:chainCapped\?ACC_CAP:0\}\)/.test(JS));
  t('期間のまとめの紙でも市への報告の表は再発防止策の表と同じ幅', /#a-stats-print \.ap-m,#a-stats-print \.ap-city(,#a-stats-print \.ap-eff)?\{width:60%\}/.test(CSS));  /* 策の効き目の表も同じ幅にそろえた（2026-12-18） */
}

console.log('\n— 現場の端末では名簿のほかの入居者マスタを読まない（2026-12-18） —');
{
  const fn = (JS.match(/function resRead_\(body\)\{[\s\S]*?\n\}/) || [''])[0];
  t('resRead_ は現場の端末で getRoster のほかを止める（SUResRead.call を呼ぶ前）', /if\(isField\(\)&&!\(body&&body\.action==='getRoster'\)\) return noGas\(\);/.test(fn) && fn.indexOf("isField()&&!(body") >= 0 && fn.indexOf("isField()&&!(body") < fn.indexOf('return resRead2_(') && /function resRead2_\(body,noGas\)\{[\s\S]*?window\.SUResRead\.call\(body,noGas/.test(JS));
  t('現場の端末の断りは「現場の端末では入居者マスタを読みません。」', /isField\(\)\?'現場の端末では入居者マスタを読みません。'/.test(fn));
  t('現場のアカウント（事務所の端末）でも getRoster のほかを読まない（役割を聞いてから）', /return roleOf_\(\)\.then\(function\(r\)\{ if\(r==='field'\) return noGas\(\);/.test(fn) && /'現場のアカウントでは入居者マスタを読みません。'/.test(fn));
  t('家族の候補の箱も現場の端末・現場のアカウントでは読まない', /field:function\(\)\{ return fieldSide_\(\); \}/.test(JS) && /function fieldSide_\(\)\{ return isField\(\)\|\|acctRole_==='field'; \}/.test(JS));
  t('権限の断りの文に役割を書かない', /'この操作をする権限がありません。管理者に確かめてください。'/.test(JS) && !/事務所・管理者のアカウントでログインしているか確かめてください。'/.test(JS));
  t('用途が現場に変わった時、書きかけがあれば読み込み直さずに知らせる', /if\(view==='app'&&isDirty_\(\)\)\{[\s\S]{0,200}?setMsg\('a-dmsg','この端末の用途が「現場」に変わりました。/.test(JS));
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
if (fail) process.exitCode = 1;
