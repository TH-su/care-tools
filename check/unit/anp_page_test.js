/* 「委員会・研修・訓練」の画面の守りと登録・メニューの札（2026-12-26 本人指示）の試験
   実行: node check/unit/anp_page_test.js
   守ること:
     ・事務所向けのアプリとして登録し、役割を確かめてから中身を読む。現場の端末では何も読まない
     ・端末に残すのは表示の選びだけ。console に出さない。事故報告書からは数に要る列だけを読む（氏名の列を読まない）
     ・メニューの札は管理者だけ・数だけ・.due でない。札の文は計算の部品（AnpCalc.badgeText）と同じ
     ・メニュー・使い方・施設情報の節・公開の許可・決まりの文書に登録がある
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 400) : '')); } }
const A = require(path.join(ROOT, 'anp-calc.js'));
const HTML = read('annual-plan.html'), JS = read('anp.js'), WIN = read('anp-win.js'), TABS = read('anp-tabs.js'), BADGE = read('su-anp-badge.js');
const ALL = JS + WIN + TABS;
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

say('1. 入口の守り');
t('事務所向けのアプリの表に、現場は開けない既定で登録がある', /key: 'annual-plan', href: 'annual-plan\.html'[^}]*def: \{ office: true, field: false \}/.test(read('su-app-gate.js')));
t('画面は役割の確かめの部品を読み、無ければ開かない', /su-app-gate\.js\?v=/.test(HTML) && /if \(!root\.SUAppGate \|\|/.test(JS) && /SUAppGate\.run\('annual-plan'/.test(JS));
const boot = JS.slice(JS.indexOf('function boot('));
t('現場の端末の止めは、役割の確かめ・読み込みより前', boot.indexOf('isField()') >= 0 && boot.indexOf('isField()') < boot.indexOf('SUAppGate.run') && boot.indexOf('SUAppGate.run') < boot.indexOf('start'), [boot.indexOf('isField()'), boot.indexOf('SUAppGate.run')]);
t('読み込みは役割の確かめの後だけ（起動の外から共通 DB を読まない）', !/^\s*(load|rpc)\(/m.test(strip(JS).split('function boot(')[0].split('\n').filter((l) => /^  \S/.test(l) && !/^  (function|var|\/\/)/.test(l)).join('\n')));

say('2. 端末に残さない・外へ出さない');
const keys = (ALL.match(/localStorage\.(?:getItem|setItem|removeItem)\(([^,)]+)/g) || []).map((m) => m.replace(/^.*\(/, ''));
t('端末で読む・書く鍵は 端末の用途 と 表示の選び だけ', keys.length > 0 && keys.every((k) => k === "'su_device_role'" || k === 'VIEW_KEY'), keys);
t('端末に書くのは表示の選びだけ', (ALL.match(/localStorage\.setItem\(([^,)]+)/g) || []).every((m) => /VIEW_KEY/.test(m)) && !/sessionStorage/.test(ALL));
t('console に出さない', !/console\./.test(strip(ALL)) && !/console\./.test(strip(BADGE)) && !/console\./.test(strip(read('anp-calc.js'))));
const sel = (WIN.match(/ACC_SEL\s*=\s*'([^']+)'/) || [])[1] || '';
t('事故報告書から読む列に氏名・本文の列が無い', sel.length > 0 && !/name|detail|memo|note|text|body/i.test(sel), sel);
t('画面に直接入れる HTML は紙の箱だけ（紙は計算の部品がエスケープして組む）', (strip(ALL).match(/\.innerHTML\s*=/g) || []).length === 1 && /box\.innerHTML = html/.test(JS));
t('外部の AI の中継・外の住所を呼ばない', !/su-ai|functions\/v1|https?:\/\/(?!www\.w3\.org)/.test(strip(ALL)));
t('開催した記録を読み込みの時に作らない（会議の保存は人が押した時の道だけ）', !/putMeet|cmt_meet_put/.test(JS.slice(JS.indexOf('function load('), JS.indexOf('function putAnp('))) && !/status: 'held'/.test(JS));

say('2b. 表から貼ってまとめて入れる・見張りの前と後・実施状況の一覧（2026-12-31 本人指示）');
{
  const T2 = strip(TABS), run = T2.slice(T2.indexOf('function pasteRun('), T2.indexOf('function pasteBox('));
  t('貼った表を入れる道は、確かめの窓の後だけ（読んだだけ・貼っただけでは保存しない）', run.indexOf('X.confirm(') > 0 && run.indexOf('X.confirm(') < run.indexOf('pasteRec(row)') && !/putAnp|putMeet/.test(T2.slice(T2.indexOf('function pasteRead('), T2.indexOf('function pasteRec('))));
  t('入れるのは✔︎を付けた、直す所の無い行だけ（名前から種類を選んだ行は、初めは✔︎を外す）', /P\.on\[row\.line\] && pasteCan\(row\)/.test(run) && /function pasteCan\(row\) \{ return !row\.errs\.length && !!row\.code && !row\.dup && !pasteWhy\(row\)\.length; \}/.test(T2) && /P\.on\[row\.line\] = pasteCan\(row\) && !row\.guess/.test(T2));
  t('保存の呼び出しは、貼り付けでは pasteRec の1か所だけ', (T2.slice(T2.indexOf('function pasteExists('), T2.indexOf('function watchPre(')).match(/X\.put(Anp|Meet)\(/g) || []).length === 2 && /function pasteRec\(row\)[\s\S]{0,400}kind: 'past'/.test(T2));
  t('委員会の紙の記録の決まった文は計算の部品の1か所', /PAPER = A\.PAPER/.test(T2) && !/紙・ファイルで保管している記録のとおり/.test(T2));
  t('1件ずつ入れる欄は残っている', /'入れる'/.test(T2) && /入れた過去の記録/.test(T2));
  const pre = T2.slice(T2.indexOf('function watchPre('), T2.indexOf('var FROM ='));
  t('見張りの前と後は数えるだけ（保存しない・控えを書かない）', pre.length > 100 && !/putAnp|putMeet|syncWatch|saveCfg/.test(pre) && /X\.watchCount\(/.test(pre));
  t('実施状況の一覧は、施設情報を待つ印刷の道を通す', /function printStatus\(\)[\s\S]{0,900}A\.statusSheet\(/.test(strip(JS)) && /function printStatus\(\)[\s\S]{0,1400}printHtml\(/.test(strip(JS)));
  const CSS = read('anp.css'), st = CSS.split('\n').filter((l) => /anps-st/.test(l)).join('\n');
  t('実施状況の紙の型は印刷の中・字の大きさで収める（縮小の指定なし）', st.length > 0 && !/zoom|transform/.test(st) && CSS.indexOf('.anps.anps-st') > CSS.indexOf('@media print'));
  t('使い方に 貼って入れる・見張りの前と後・実施状況の一覧 がある', ['記入用の表を写す', '一覧で確かめる', '実施状況の一覧を刷る（A4）', '見張りを始める日'].every((w) => read('help.html').indexOf(w) >= 0));
}

say('2c. （未記録）の表示（2027-01-01 本人指示）');
{
  const J = strip(JS), TB = strip(TABS), need = J.slice(J.indexOf('function openNeed('), J.indexOf('function slotKey(')), box = TB.slice(TB.indexOf('function needBox('), TB.indexOf('function pastList('));
  t('ますの文字は「（未記録）」・読み上げの名前は「開催が必要だった月・記録なし」', /kids: \['（未記録）'\], label: '開催が必要だった月・記録なし', need: true/.test(J));
  t('（未記録）のますは、回の窓でなく「過去の記録」へ移る道を通る', /if \(e\.need\) openNeed\(r, e\.slot\); else openSlot\(/.test(J) && need.length > 100 && /S\.tab = 'past'/.test(need) && !/X\.win\.open|openSlot\(/.test(need));
  t('（未記録）の道と一覧は、記録を作らない・保存しない', box.length > 100 && !/putAnp|putMeet|_put|saveCfg|kind: '|status: '/.test(need + box));
  t('紙の道に（未記録）を渡さない（計算の部品の紙にも文字が無い）', !/未記録/.test(strip(read('anp-calc.js'))));
  t('使い方に（未記録）と いつから必要か がある', ['（未記録）', 'いつから必要か'].every((w) => read('help.html').indexOf(w) >= 0));
}

say('3. メニューの札');
let opt = null;
const win = { SUTileBadge: { make: (o) => { opt = o; return { start() {}, apply() {} }; } } };
vm.runInNewContext(BADGE, { window: win });
t('札は管理者だけ・数だけの口・.due でない名前', !!opt && opt.href === 'annual-plan.html' && opt.cls === 'anpdue' && JSON.stringify(opt.roles) === '["admin"]' && opt.rpc === 'anp_badge');
const cases = [null, {}, { ok: false, over: 3 }, { ok: true }, { ok: true, over: 0, staff: 0 }, { ok: true, over: 2, staff: 0 }, { ok: true, over: 0, staff: 5 }, { ok: true, over: 12, staff: 3 }, { ok: true, over: -1, staff: 1.5 }, { ok: true, over: '4', staff: null }, { ok: true, over: 100001, staff: 1 }];
t('札の文は計算の部品と同じ', cases.every((c) => win.SUAnpBadge.text(c) === A.badgeText(c)), cases.map((c) => [win.SUAnpBadge.text(c), A.badgeText(c)]));
t('共通の作りが無ければ何もしない', (() => { const w = {}; vm.runInNewContext(BADGE, { window: w }); return !w.SUAnpBadge; })());
const IDX = read('index.html');
const ver = (s, f) => (s.match(new RegExp(f.replace('.', '\\.') + '\\?v=([0-9.-]+)', 'g')) || []);
t('メニューは札の部品を、先読みと同じ版で読み、付け直しと開始を呼ぶ', ver(IDX, 'su-anp-badge.js').length === 2 && new Set(ver(IDX, 'su-anp-badge.js')).size === 1 && /SUAnpBadge\.apply\(main\)/.test(IDX) && /SUAnpBadge\.start\(main\)/.test(IDX));
t('メニューの札の見た目は .tile .anpdue（3か所）', (IDX.match(/\.tile \.anpdue \{/g) || []).length === 3);

say('4. 登録');
const def = JSON.parse((IDX.match(/<script type="application\/json" id="menuDef">([\s\S]*?)<\/script>/) || [])[1] || '{}');
const tiles = JSON.stringify(def).match(/\{[^{}]*"href":"annual-plan\.html"[^{}]*\}/) || [];
t('メニューに1件・事務所だけ', tiles.length === 1 && /"officeOnly":true/.test(tiles[0]) && /"nm":"委員会・研修・訓練"/.test(tiles[0]), tiles);
t('施設情報の節 annualPlan を読める', /annualPlan: function \(p\) \{ return p\.annualPlan; \}/.test(read('su-facility.js')) && /\.section\('annualPlan'\)/.test(JS));
t('使い方の節と行き先', /id="sec-annual-plan"/.test(read('help.html')) && /'annual-plan': 'h-annual-plan'/.test(read('help-sec.js')) && /'annual-plan\.html': 'annual-plan'/.test(read('su-shell.js')) && fs.existsSync(path.join(ROOT, 'help-img', 'annual-plan.webp')));
t('画面の末尾に ほかのアプリの丸 → 不具合を報告 の順で置く', HTML.indexOf('su-appnav.js?v=') > 0 && HTML.indexOf('su-appnav.js?v=') < HTML.indexOf('su-report.js?v=') && /data-tool="委員会・研修・訓練"/.test(HTML));
const GI = read('.gitignore');
t('公開の許可に部品が全部ある', ['annual-plan.html', 'anp.js', 'anp-win.js', 'anp-tabs.js', 'anp-calc.js', 'anp.css', 'su-anp-badge.js', 'ds-tokens.css', 'check/annual_plan_e2e.mjs', '.claude/rules/annual-plan.md'].every((f) => GI.split('\n').includes('!/' + f)));
const CM = read('CLAUDE.md');
t('決まりの文書の索引・施設情報の節の一覧・外部の AI へ送らない の行がある', /\.claude\/rules\/annual-plan\.md` … /.test(CM) && /voiceNote・annualPlan と、/.test(CM) && /外部の AI へ送ってよいのは、次の3つ/.test(CM) && /「委員会・研修・訓練」の開催の案内[^\n]*外部の AI へは送らない/.test(read('.claude/rules/annual-plan.md')));
t('画面が読む部品の版が、部品ごとに1種類', ['anp.js', 'anp-win.js', 'anp-tabs.js', 'anp-calc.js'].every((f) => new Set(ver(HTML, f)).size === 1));

say('');
say('合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
