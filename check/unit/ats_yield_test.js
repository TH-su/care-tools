/* 採用管理の集計「経路ごとの歩留まりと採用費用」の試験（2026-12-08 本人指示）
   実行: node check/unit/ats_yield_test.js
   守ること:
     1. 経路ごとに 応募→面接→内定→入職→3か月定着 の人数を数え、先の段階に進んだ方は前の段階も通ったと数える（歩留まりが 100% を超えない）
     2. 3か月定着: 入職日＋3か月（月末は丸める）が今日より先なら判定待ち・職員マスタで3か月の日より前に退職なら定着でない・
        職員マスタを読めない・職員IDが無い・読めない退職日は「確かめられない」（0 と言わない）。率の分母は判定できた入職だけ
     3. 費用: 月額×期間と掲載の期間の重なる月数＋成功報酬×入職。1人あたりは入職0人なら「—」。崩れた設定は経路ごと捨てる
     4. 期間: 前年度・期間を指定（逆さまなら入れ替える・形の違う日付は捨てる）
     5. 氏名を出さない: 表に出る経路は決まった名前だけ（紹介者の名字などは「紹介」「その他」へ）・返す形に氏名・電話・id の鍵が無い
     6. 画面: 集計のタブに表・期間の指定・印刷のボタン・設定に費用の欄がある・紙（A4 横）と画面の表は同じ関数で作り esc を通す・
        紙と表に氏名の列が無い・職員マスタの一覧は退職日だけを持つ・列の無い DB では「まだ使えません」
   ★氏名はすべて架空。 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'ats-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const J = JSON.stringify;
const TODAY = '2026-12-08';
const ALL = { from: '', to: '' };
const row = (rows, s) => rows.find((r) => r.source === s);

console.log('\n— 1. 段階を通った数え方と歩留まり —');
{
  const ap = [
    { sources: ['ジョブメドレー'], received_on: '2026-05-01', stage: 'applied' },
    { sources: ['ジョブメドレー'], received_on: '2026-05-02', stage: 'interview', interviews: 1 },
    /* 面接の記録が無いまま内定 → 面接も通ったと数える */
    { sources: ['ジョブメドレー'], received_on: '2026-05-03', stage: 'declined', reached: 'offer' },
    /* 取り込み元で入職済み（面接・内定の記録なし） */
    { sources: ['ジョブメドレー'], received_on: '2026-05-04', stage: 'hired', legacy_hired: true, start_on: '2026-06-01', staff_id: 'S1' },
    { sources: ['Indeed'], received_on: '2026-06-01', stage: 'rejected', interview_on: '2026-06-05' }
  ];
  const y = C.sourceYield(ap, { today: TODAY, range: ALL, staffMap: { S1: '' } });
  const jm = row(y.rows, 'ジョブメドレー');
  t('ジョブメドレー: 応募4・面接3・内定2・入職1', jm.n === 4 && jm.interviewed === 3 && jm.offered === 2 && jm.hired === 1, jm);
  t('Indeed: 取り込みの面接日だけでも面接に数える', row(y.rows, 'Indeed').interviewed === 1 && row(y.rows, 'Indeed').offered === 0);
  t('合計は1人を1回: 応募5・面接4・内定2・入職1', y.tot.n === 5 && y.tot.interviewed === 4 && y.tot.offered === 2 && y.tot.hired === 1, y.tot);
  t('歩留まりは前の段階が分母で 100% を超えない', y.rows.every((r) => r.interviewed <= r.n && r.offered <= r.interviewed && r.hired <= r.offered && r.retained <= r.hired));
  t('前の段階との比: 0除算は「—」・四捨五入の%', C.stepRate(1, 0) === '—' && C.stepRate(2, 3) === '67%' && C.stepRate(0, 4) === '0%');
}

console.log('\n— 2. 3か月定着 —');
{
  const h = (start, staff) => ({ stage: 'hired', start_on: start, staff_id: staff });
  const map = { A: '', B: '2026-02-27', C: '2026-02-28', D: 'あとで', E: '2026-03-31' };
  t('11/30 入職の3か月の日は 2/28（月末で丸める）: 2/27 退職は定着でない', C.retainState(h('2025-11-30', 'B'), map, TODAY) === 'no');
  t('3か月の日（2/28）ちょうどの退職は定着', C.retainState(h('2025-11-30', 'C'), map, TODAY) === 'yes');
  t('在籍（退職日なし）は定着', C.retainState(h('2025-11-30', 'A'), map, TODAY) === 'yes');
  t('3か月の日が今日ちょうど → 判定できる／明日 → 判定待ち',
    C.retainState(h('2026-09-08', 'A'), map, TODAY) === 'yes' && C.retainState(h('2026-09-09', 'A'), map, TODAY) === 'wait');
  t('判定待ちは職員マスタを読めなくても判定待ち', C.retainState(h('2026-11-01', 'A'), null, TODAY) === 'wait');
  t('職員マスタを読めない・職員IDが無い・一覧に無い・読めない退職日・入職日が無い → 確かめられない',
    C.retainState(h('2025-01-01', 'A'), null, TODAY) === 'unknown' && C.retainState(h('2025-01-01', ''), map, TODAY) === 'unknown' &&
    C.retainState(h('2025-01-01', 'Z'), map, TODAY) === 'unknown' && C.retainState(h('2025-01-01', 'D'), map, TODAY) === 'unknown' &&
    C.retainState(h('', 'A'), map, TODAY) === 'unknown');
  t('形の違う入力でも止まらない', C.retainState(null, map, TODAY) === 'unknown' && C.retainState(h('2025-01-01', 'A'), 'x', TODAY) === 'unknown');
  const ap = [
    { sources: ['紹介'], received_on: '2025-10-01', stage: 'hired', start_on: '2025-11-30', staff_id: 'A' },
    { sources: ['紹介'], received_on: '2025-10-02', stage: 'hired', start_on: '2025-11-30', staff_id: 'B' },
    { sources: ['紹介'], received_on: '2026-10-01', stage: 'hired', start_on: '2026-11-01', staff_id: 'A' },
    { sources: ['紹介'], received_on: '2025-10-03', stage: 'hired', start_on: '2025-11-30', staff_id: '' }
  ];
  const s = row(C.sourceYield(ap, { today: TODAY, range: ALL, staffMap: map }).rows, '紹介');
  t('定着1・定着でない1・判定待ち1・確かめられない1（分母は判定できた2）', s.hired === 4 && s.retained === 1 && s.left === 1 && s.wait === 1 && s.unknown === 1 && s.judged === 2, s);
  const s2 = row(C.sourceYield(ap, { today: TODAY, range: ALL, staffMap: null }).rows, '紹介');
  t('職員マスタを読めない時は定着を0と言わず「確かめられない」', s2.retained === 0 && s2.judged === 0 && s2.unknown === 3 && s2.wait === 1);
  t('3か月は RETAIN_MONTHS', C.RETAIN_MONTHS === 3);
}

console.log('\n— 3. 費用と1人あたり —');
{
  t('金額: 空は0・カンマ・円・全角を読む・負・小数・上限超えは null',
    C.costAmount('') === 0 && C.costAmount('３０，０００円') === 30000 && C.costAmount(-1) === null && C.costAmount('1.5') === null &&
    C.costAmount(10000000) === 10000000 && C.costAmount(10000001) === null && C.costAmount('abc') === null);
  const nc = C.normCosts({
    'ジョブメドレー': { monthly: 30000, perHire: 0, from: '2026-04', to: '' },
    'Indeed': { monthly: '0', perHire: '100,000' },
    '見本 一郎': { monthly: 1 },                         /* 決まった名前でない経路（人の名前など）は捨てる */
    'ハローワーク': { monthly: -5 },                     /* 崩れた経路はその分だけ捨てる */
    '紹介': { monthly: 0, perHire: 0 },                  /* 両方0は持たない */
    'タイミー': { monthly: 1, from: '2026-05', to: '2026-04' }
  });
  t('費用の設定: 決まった名前の崩れていない経路だけ', J(Object.keys(nc).sort()) === J(['Indeed', 'ジョブメドレー']) && nc.Indeed.perHire === 100000, nc);
  t('費用の設定: 形の違う入力は空', J(C.normCosts(null)) === '{}' && J(C.normCosts([])) === '{}' && J(C.normCosts('x')) === '{}');
  t('月数: 同じ月は1・年をまたぐ・逆さまは0', C.monthsIn('2026-04', '2026-04') === 1 && C.monthsIn('2025-11', '2026-02') === 4 && C.monthsIn('2026-05', '2026-04') === 0);
  const ap = [
    { sources: ['ジョブメドレー'], received_on: '2026-05-01', stage: 'hired', start_on: '2026-06-01', staff_id: 'S1' },
    { sources: ['ジョブメドレー'], received_on: '2026-05-02', stage: 'applied' },
    { sources: ['Indeed'], received_on: '2026-06-01', stage: 'hired', start_on: '2026-07-01', staff_id: 'S2' },
    { sources: ['Indeed', 'ジョブメドレー'], received_on: '2026-07-01', stage: 'hired', start_on: '2026-08-01', staff_id: 'S3' },
    { sources: ['求人誌'], received_on: '2026-07-02', stage: 'applied' }
  ];
  const costs = { 'ジョブメドレー': { monthly: 30000, perHire: 0, from: '2026-04', to: '' }, 'Indeed': { monthly: 0, perHire: 100000 }, 'タウンワーク': { monthly: 20000, from: '2026-10', to: '2026-11' } };
  const sm = { S1: '', S2: '2026-08-15', S3: '' };
  const y = C.sourceYield(ap, { today: TODAY, range: ALL, staffMap: sm, costs });
  const jm = row(y.rows, 'ジョブメドレー'), id = row(y.rows, 'Indeed');
  t('全期間の月額は掲載の始まり（2026-04）から今月（2026-12）まで9か月', jm.months === 9 && jm.cost === 270000, jm);
  t('成功報酬は入職の人数×（複数経路の方はそれぞれの経路に入る）', id.hired === 2 && id.cost === 200000 && id.months === 0, id);
  t('1人あたり: 入職と定着で割る（Indeed は定着1＝S2 は3か月の前に退職）', id.perHired === 100000 && id.retained === 1 && id.perRetained === 200000, id);
  t('費用の無い経路は「—」（null）', row(y.rows, '求人誌').cost === null && row(y.rows, '求人誌').perHired === null && C.yen(null) === '—');
  t('応募の無い経路も、期間に月額が掛かっていれば行を出す', row(y.rows, 'タウンワーク') && row(y.rows, 'タウンワーク').cost === 40000 && row(y.rows, 'タウンワーク').n === 0);
  t('合計: 費用は経路の和・入職は1人1回（3人）・1人あたりは四捨五入', y.tot.cost === 270000 + 200000 + 40000 && y.tot.hired === 3 && y.tot.perHired === Math.round(510000 / 3), y.tot);
  t('入職0人の1人あたりは「—」', C.sourceYield([{ sources: ['Indeed'], received_on: '2026-06-01', stage: 'applied' }], { today: TODAY, range: ALL, costs }).tot.perHired === null);
  t('費用の設定が無い時は合計の費用も「—」', C.sourceYield(ap, { today: TODAY, range: ALL }).tot.cost === null);
  t('金額の表示は3桁ごとのカンマと円', C.yen(1234567) === '1,234,567円' && C.yen(0) === '0円');
  const ry = C.sourceYield(ap, { today: TODAY, range: { from: '2026-06-01', to: '2026-06-30' }, staffMap: sm, costs });
  t('期間を区切ると、月額はその期間と掲載の重なる月（6月だけ＝1か月）・応募はその期間の受付だけ',
    row(ry.rows, 'ジョブメドレー').months === 1 && row(ry.rows, 'ジョブメドレー').cost === 30000 && ry.tot.n === 1 && row(ry.rows, 'Indeed').n === 1, ry.rows);
  t('掲載の期間が期間の外なら月額は0か月', C.feeMonths({ monthly: 1, from: '2025-01', to: '2025-03' }, { from: '2026-04-01', to: '2027-03-31' }, '2024-01', '2026-12') === 0);
}

console.log('\n— 4. 期間 —');
{
  t('前年度: 12月は前の年の4月〜3月', J(C.periodRange2('pfy', TODAY)) === J({ from: '2025-04-01', to: '2026-03-31' }));
  t('前年度: 3月は2年前の4月から', J(C.periodRange2('pfy', '2026-03-15')) === J({ from: '2024-04-01', to: '2025-03-31' }));
  t('期間を指定: 逆さまは入れ替える・形の違う日付は捨てる',
    J(C.periodRange2('custom', TODAY, '2026-06-30', '2026-04-01')) === J({ from: '2026-04-01', to: '2026-06-30' }) &&
    J(C.periodRange2('custom', TODAY, '2026/04/01', 'x')) === J({ from: '', to: '' }));
  t('今までの期間は今までどおり', J(C.periodRange2('month', TODAY)) === J(C.periodRange('month', TODAY)) && J(C.periodRange2('fy', TODAY)) === J(C.periodRange('fy', TODAY)));
  t('期間の種類の一覧', J(C.PERIOD_KINDS) === J(['month', '3m', 'fy', 'pfy', 'all', 'year', 'custom']));
}

console.log('\n— 5. 氏名を出さない —');
{
  const ap = [
    { name: '甲野 一郎', phones: [{ num: '000-0000-0001' }], id: 'id-1', sources: ['乙川さん紹介'], received_on: '2026-05-01', stage: 'applied' },
    { name: '丙山 三郎', id: 'id-2', sources: ['丁村'], received_on: '2026-05-02', stage: 'applied' },
    { name: '戊田 四郎', id: 'id-3', sources: ['よくわからない媒体'], received_on: '2026-05-03', stage: 'applied' },
    { name: '己島 五郎', id: 'id-4', sources: [], received_on: '2026-05-04', stage: 'applied' },
    { name: '庚野 六郎', id: 'id-5', sources: ['indeed', 'Indeed'], received_on: '2026-05-05', stage: 'applied' }
  ];
  const y = C.sourceYield(ap, { today: TODAY, range: ALL });
  const names = y.rows.map((r) => r.source).sort();
  t('経路は決まった名前か（経路なし）だけ', names.every((n) => C.SOURCE_NAMES.indexOf(n) >= 0 || n === '（経路なし）'), names);
  t('紹介者の名字・「〜さん紹介」は「紹介」、知らない媒体は「その他」', row(y.rows, '紹介').n === 2 && row(y.rows, 'その他').n === 1);
  t('同じ経路の書き方の揺れは1回だけ数える（複数経路に数えない）', row(y.rows, 'Indeed').n === 1 && y.multiSource === 0);
  const js = J(y);
  t('返す形に氏名・電話・応募者の id・紹介者の名字が入らない', !/甲野|乙川|丙山|丁村|戊田|己島|庚野|000-0000|id-\d|"name"|"phones"|"id"/.test(js), js);
}

console.log('\n— 6. 画面と紙 —');
{
  const S = fs.readFileSync(path.join(ROOT, 'ats.html'), 'utf8');
    /* 関数の本文だけ（次の関数か、次の説明（/*）の手前まで） */
  const fn = (name) => { const i = S.indexOf('function ' + name + '('); if (i < 0) return ''; const js = [S.indexOf('\nfunction ', i + 10), S.indexOf('\n/*', i + 10)].filter((x) => x > 0); return S.slice(i, js.length ? Math.min.apply(null, js) : undefined); };
  t('期間に 前年度・期間を指定 を足した（今までの5つも残す）', /\['month','今月'\],\['3m','3か月'\],\['fy','今年度'\],\['pfy','前年度'\],\['all','全期間'\],\['year','年ごと'\],\['custom','期間を指定'\]/.test(S));
  t('期間を指定の時だけ始まり・終わりの日付の欄（値は形を確かめてからメモリにだけ持つ）',
    /dashPeriod==='custom'\?'<div class="fi inl"><label for="dash-from">始まり<\/label><input id="dash-from" type="date"/.test(S) &&
    /dv=AtsCalc\.isDate\(dv\)\?dv:''/.test(S) && !/(localStorage|sessionStorage)[^\n]*dash(From|To)/.test(S));
  t('集計に渡す形は段階・経路・日付・職員IDだけ（氏名・電話を渡さない）',
    /var list=apps\.map\(function\(a\)\{ return \{stage:a\.stage,sources:a\.sources,received_on:a\.received_on,reached:[^}]*start_on:a\.start_on\|\|'',staff_id:a\.staff_id\|\|'',\s*follow:frecs\?AtsCalc\.followTally\(a,frecs,stfRetire,today_\(\)\):null\}; \}\);/.test(S) &&
    !/a\.name|a\.phones/.test(fn('dashData_')));
  const yt = fn('yieldTable_');
  t('表は1つの関数（画面と紙で同じ）・値は全部 esc を通す', yt && (yt.match(/esc\(/g) || []).length >= 9 && !/\+\s*b\.(source|n|cost)\s*\+/.test(yt));
  t('表と紙に氏名の列が無い', !/氏名|a\.name|rowById_/.test(yt) && !/氏名|a\.name|rowById_/.test(fn('printDashHtml_')) && !/氏名|a\.name/.test(fn('dashYieldHtml_')));
  t('紙は A4 横・集計のタブで刷る・施設名の印（「〜 現在」があるので name）・印刷のボタンは施設情報の門を通る',
    /SUPrint\.define\('dash',\{label:'採用の集計',paper:'A4 landscape'/.test(S) && /when:function\(\)\{ return view==='app'&&tab==='dash'&&!printIv; \}/.test(S) &&
    /採用の集計（'\+esc\(today_\(\)\)\+' 現在）<span class="su-print-head su-print-head-abs at-fac" data-su-print-head="name"><\/span>/.test(S) &&
    /act==='print-dash'\) printGo_\('dash',''\)/.test(S) && /SUPrint\.setActive\(t==='sched'\?'sched':\(t==='dash'\?'dash':null\)\)/.test(S));
  t('紙にはグラフを出さない（表だけ）', !/canvas|Chart/.test(fn('printDashHtml_')));
  const lr = fn('loadRetire_');
  t('職員マスタの一覧は職員ID → 退職日だけを持ち、世代が変わったら捨てる・読めない時は「確かめられない」',
    /m\[id\]=raw\?/.test(lr) && !/r\.name|birth|phone/.test(lr) && /if\(my!==gen\) return;/.test(lr) && /stfRetire=null; stfRetireState=/.test(lr) && !/(localStorage|sessionStorage)/.test(lr));
  t('職員マスタは入職した方に職員IDがある時だけ読みに行く', /if\(f\.needStaff&&!stfRetireState\) loadRetire_\(\);/.test(S));
  t('設定: 経路ごとの費用の欄（決まった経路の名前ごと・月額・成功報酬・始まり・終わり）と保存のボタン',
    /AtsCalc\.SOURCE_NAMES\.map\(function\(n,i\)/.test(fn('costEditorHtml_')) && /data-act="save-costs"/.test(S) && /act==='save-costs'\) saveCosts_\(\)/.test(S));
  const sc = fn('saveCosts_');
  t('費用の保存: 崩れた欄があれば何も送らない・送るのは ats_cost_put だけ・列の無い DB では「まだ使えません」',
    /if\(bad\.length\)\{ setMsg\([^;]*保存していません。'\); return Promise\.resolve\(false\); \}/.test(sc) && /rpc_\('ats_cost_put',\{p_cost:out\}\)/.test(sc) && /noDb_\(e\)\)\{ costCol=false;[^}]*まだ使えません/.test(sc));
  t('ほかの設定を保存しても費用を落とさない', /costs:keepCost\}\)/.test(S) && /mail_url:settings\.mailUrl,costs:settings\.costs\}\)/.test(S));
  t('設定の行に列が無い時は費用を「まだ使えません」と出す', /costCol=!st\[0\]\|\|Object\.prototype\.hasOwnProperty\.call\(st\[0\],'cost_json'\)/.test(S));
  /* 2026-12-12 仕上げ番の届く帯で ats-calc.js に sbCsv・sbSimilar を足したので、版を 2026-12-12 へ上げた（253ee0d と同じく、版を上げるたびにここも上げる） */
  t('部品の版を上げた', /<script src="ats-calc\.js\?v=2026-12-12(\.\d+)?"><\/script>/.test(S) && /<link rel="preload" as="script" href="ats-calc\.js\?v=2026-12-12(\.\d+)?">/.test(S));
  t('console.log を足していない', !/console\.log/.test(S));
}

console.log('\n7. 反証レビューの直し');
{
  const c = { monthly: 10000, perHire: 0, from: '', to: '' };
  t('月の途中から始まる期間はその月を数えない（9/8〜12/8 は 10〜12月の3か月）', C.feeMonths(c, { from: '2026-09-08', to: '2026-12-08' }, '2026-01', '2026-12') === 3);
  t('1日から始まる期間はその月から数える', C.feeMonths(c, { from: '2026-10-01', to: '2026-12-31' }, '2026-01', '2026-12') === 3);
  t('全期間で掲載の始まりも空なら月数は決めない（null）', C.feeMonths(c, ALL, '2020-01', '2026-12') === null);
  t('全期間でも掲載の始まりがあればそこから', C.feeMonths({ monthly: 1, perHire: 0, from: '2026-10', to: '' }, ALL, '2020-01', '2026-12') === 3);
  const apps = [
    { stage: 'hired', sources: ['ハローワーク'], received_on: '2026-10-01', start_on: '2026-11-01', staff_id: 'S1' },
    { stage: 'hired', sources: ['ハローワーク'], received_on: '2026-08-01', start_on: '2026-08-01', staff_id: 'S2' },
  ];
  const sm = { S1: '', S2: '' };
  const y = C.sourceYield(apps, { today: TODAY, range: ALL, staffMap: sm, costs: { 'ハローワーク': { monthly: 5000, perHire: 0, from: '', to: '' } } });
  const r = row(y.rows, 'ハローワーク');
  t('全期間で掲載の始まりが空の経路は月額を入れず noFrom に挙げる', r && r.noFrom === true && r.months === 0 && J(y.noFrom) === J(['ハローワーク']));
  t('判定待ちの方がいる行は定着1人あたりを出さない', r && r.wait === 1 && r.retained === 1 && r.perRetained === null);
  const two = [{ stage: 'hired', sources: ['ジョブメドレー', 'Indeed'], received_on: '2026-10-01', start_on: '2026-10-02', staff_id: '' }];
  const y2 = C.sourceYield(two, { today: TODAY, range: { from: '2026-10-01', to: '2026-12-31' }, staffMap: {}, costs: {
    'ジョブメドレー': { monthly: 0, perHire: 100000, from: '', to: '' }, 'Indeed': { monthly: 0, perHire: 30000, from: '', to: '' } } });
  t('経路が2つの方の成功報酬は、各経路の行には入るが合計は高い方を1回だけ', row(y2.rows, 'ジョブメドレー').cost === 100000 && row(y2.rows, 'Indeed').cost === 30000 && y2.tot.cost === 100000 && y2.tot.hired === 1);
}
{
  const S = fs.readFileSync(path.join(ROOT, 'ats.html'), 'utf8');
  t('退職日が時刻つきの時は日本時間の日付にする', /function jstDate_\(v\)\{ var t=Date\.parse\(v\);[^}]*\+9\*3600\*1000/.test(S) && /\?jstDate_\(raw\):AtsCalc\.normDate\(raw\)/.test(S));
  t('設定を保存して描き直しても、保存しなかった方の欄の入力を残す', /var rk=keepInputs_\('cost-'\); paintAll_\(\); rk\(\);/.test(S) && /var rk=keepInputs_\('set-'\); paintAll_\(\); rk\(\);/.test(S) && !/(localStorage|sessionStorage)/.test(S.slice(S.indexOf('function keepInputs_'), S.indexOf('function periodText_'))));
  t('職員マスタを読んでいる途中の紙は「読んでいる途中」と書く', /stfRetireState==='loading'\?'職員マスタを読んでいる途中のため'/.test(S));
}

console.log('\n— 7. 前からある「経路ごと」の率の表も決まった名前にそろえる（2026-12-08） —');
{
  const ap = [
    { stage: 'applied', sources: ['架空さん紹介'], received_on: '2026-10-01' },
    { stage: 'applied', sources: ['甲野'], received_on: '2026-10-02' },
    { stage: 'applied', sources: ['知人（架空乙）', '紹介'], received_on: '2026-10-03' },
    { stage: 'applied', sources: ['架空の謎の媒体'], received_on: '2026-10-04' },
    { stage: 'applied', sources: ['indeed'], received_on: '2026-10-05' },
    { stage: 'applied', sources: [], received_on: '2026-10-06' }
  ];
  const f = C.funnel(ap, '', '');
  const names = f.sources.map((s) => s.source);
  t('経路は決まった名前か（経路なし）だけ', names.every((n) => C.SOURCE_NAMES.indexOf(n) >= 0 || n === '（経路なし）'), names);
  t('紹介者の名字・名前の入った書き方は表に出ない', !names.some((n) => /架空|甲野|乙/.test(n)) && !JSON.stringify(f).match(/架空|甲野/), names);
  t('同じ名前にそろった経路は1人を1件だけ数え、複数経路にも数えない', f.sources.find((s) => s.source === '紹介').n === 3 && f.multiSource === 0, f.sources);
  t('表に無い書き方はその他・経路が空は（経路なし）・大文字小文字の違いはそろえる', f.sources.find((s) => s.source === 'その他').n === 1 && f.sources.find((s) => s.source === '（経路なし）').n === 1 && f.sources.find((s) => s.source === 'Indeed').n === 1, f.sources);
  const S = fs.readFileSync(path.join(ROOT, 'ats.html'), 'utf8');
  const css = (S.match(/@media screen\{ \.ys\{[^\n]*\}/) || [''])[0];
  t('画面だけ: 経路ごとの表の経路の列を折らない（印刷の指定ではない）', /\.d-src \.tbl th:first-child,\.d-src \.tbl td:first-child\{white-space:nowrap\}/.test(css), css);
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
