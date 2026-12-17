/* 入居申込・調整の「段階ごとの集計（経路別）」の試験（admission-kpi-calc.js・2026-12-12 本人指示）。
   守ること:
     A 期間: 今月・先月・直近3か月・直近6か月・今年度・指定。境目の日を含む。逆さの指定・崩れた日付は使わない
     B 件数: 問い合わせの日が期間に入る案件だけ。段階を飛ばしても前の段階を通った数に入る。見送りは見送る前の段階まで。削除は数えない
     C 通過率: 前の段階が0件の時は出さない
     D 平均の日数: 両方に日付があり逆さでない案件だけ・件数を添える
     E 今7日以上止まっている: 期間に関係なく進行中だけ。7日ちょうどは入り、6日は入らない。日付の無い案件は別に数える
     F 経路の並び（画面の経路の順・知らない経路・未記入は最後）と合計
     G 氏名・ふりがな・電話・紹介元が表と注記に1つも出ない。危険な文字の経路名はエスケープする
     H 画面: 部品を読み、集計の画面に期間の選び方・印刷のボタン・紙の箱を置き、紙は施設名と印刷日の印を持ち、
       新しい箱に案件の札（氏名入り）を入れない。期間の控えは決まった値だけ
     I 受入れ案内: 経路に「受入れ案内」があり段階ごとの集計に並ぶ・箱に今月と直近3か月の4段階の数と刷った回数・氏名と紹介元を出さない
   実行: node check/unit/admission_kpi_calc_test.js
   架空データのみ。 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const K = require(path.join(ROOT, 'admission-kpi-calc.js'));
const html = fs.readFileSync(path.join(ROOT, 'admission-flow.html'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } }

console.log('A 期間');
{
  const T = '2026-12-12';
  t('今月', JSON.stringify(K.periodRange('m0', T)).includes('"from":"2026-12-01","to":"2026-12-12"'));
  const m1 = K.periodRange('m1', T);
  t('先月は月の初めから終わりまで', m1.from === '2026-11-01' && m1.to === '2026-11-30', m1);
  const m1j = K.periodRange('m1', '2026-01-05');
  t('1月の先月は前の年の12月', m1j.from === '2025-12-01' && m1j.to === '2025-12-31', m1j);
  t('直近3か月', K.periodRange('m3', T).from === '2026-10-01');
  t('直近6か月（既定・知らない値も）', K.periodRange('m6', T).from === '2026-07-01' && K.periodRange('zzz', T).from === '2026-07-01' && K.periodRange('zzz', T).preset === 'm6');
  t('今年度（12月）は4月から', K.periodRange('fy', T).from === '2026-04-01');
  t('今年度（2月）は前の年の4月から', K.periodRange('fy', '2027-02-10').from === '2026-04-01');
  t('指定', K.periodRange('custom', T, '2026-05-01', '2026-05-31').ok && K.periodRange('custom', T, '2026-05-01', '2026-05-31').label === '2026/05/01〜2026/05/31');
  t('逆さの指定は使わない', K.periodRange('custom', T, '2026-06-01', '2026-05-31').ok === false);
  t('暦に無い日は使わない', K.periodRange('custom', T, '2026-02-30', '2026-03-01').ok === false && K.ymd('2026-13-01') === '' && K.ymd('abc') === '');
  t('今日が崩れていれば使わない', K.periodRange('m0', 'x').ok === false);
}

/* 架空の案件。氏名などは見本の語（表に出ないことを G で確かめる） */
function C(o) { return Object.assign({ id: 'x', name: '見本 太郎', kana: 'みほん たろう', phone: '000-0000-0000', sourceDetail: '見本居宅', source: 'ケアマネ紹介', stage: 'inquiry', stageDates: {} }, o); }
const cands = [
  C({ id: 'a1', stage: 'movedin', stageDates: { inquiry: '2026-11-01', tour: '2026-11-04', applied: '2026-11-10', screening: '2026-11-12', decided: '2026-11-15', contracted: '2026-11-20', movedin: '2026-11-25' } }),
  /* 見学を飛ばして申込 */
  C({ id: 'a2', stage: 'applied', stageDates: { inquiry: '2026-11-02', applied: '2026-11-03' } }),
  /* 見学の後で見送り */
  C({ id: 'a3', stage: 'lost', stageDates: { inquiry: '2026-11-30', tour: '2026-12-01', lost: '2026-12-02' } }),
  /* 期間の外（前の日） */
  C({ id: 'a4', stage: 'tour', stageDates: { inquiry: '2026-10-31', tour: '2026-11-01' } }),
  /* 削除 */
  C({ id: 'a5', deleted: true, stage: 'tour', stageDates: { inquiry: '2026-11-05', tour: '2026-11-06' } }),
  /* 病院・問い合わせの日が無く見学の日から（日付が逆さの申込） */
  C({ id: 'b1', source: '病院・連携室', stage: 'applied', stageDates: { tour: '2026-11-08', applied: '2026-11-01' } }),
  /* 未記入の経路・入居審査中 */
  C({ id: 'c1', source: '', stage: 'screening', stageDates: { inquiry: '2026-11-15', tour: '2026-11-16', applied: '2026-11-17', screening: '2026-12-05' } }),
  /* 日付が無い */
  C({ id: 'd1', source: 'Web', stage: 'inquiry', stageDates: {} }),
  /* 知らない経路 */
  C({ id: 'e1', source: '見本の経路', stage: 'inquiry', stageDates: { inquiry: '2026-11-20' } }),
];
const S = K.summarize(cands, { from: '2026-11-01', to: '2026-11-30', today: '2026-12-12' });
const row = (k) => S.rows.find((r) => r.key === k);

console.log('B 件数');
{
  const cm = row('ケアマネ紹介');
  t('ケアマネ紹介: 期間の両端を含み、外と削除は数えない（問い合わせ3件）', cm && cm.n[0] === 3, cm && cm.n);
  t('見学を飛ばして申込も見学に入る・見送りは見学まで（見学3・申込2・契約1・入居1）', cm && cm.n.join(',') === '3,3,2,1,1', cm && cm.n);
  const hb = row('病院・連携室');
  t('問い合わせの日が無い時は早い段階の日で期間に入れる', hb && hb.n.join(',') === '1,1,1,0,0', hb && hb.n);
  const ns = row(K.NO_SOURCE);
  t('入居審査は申込に入り、契約には入らない', ns && ns.n.join(',') === '1,1,1,0,0', ns && ns.n);
  t('日付の無い案件は別に数える', S.noDate === 1);
  t('合計', S.total.n.join(',') === '6,5,4,1,1', S.total.n);
}

console.log('C 通過率');
{
  t('前が0件なら出さない', K.rate(0, 0) === null && K.rate(3, 2) === 67);
  const tb = K.renderTables(S);
  t('表に通過率が出る（見学→申込 4/5=80%）', /80%/.test(tb));
}

console.log('D 平均の日数');
{
  const cm = row('ケアマネ紹介');
  t('問い合わせ→見学は a1(3日)・a3(1日)の平均2日', K.avg(cm.gaps[0]) === 2 && cm.gaps[0].n === 2, cm.gaps[0]);
  t('問い合わせ→入居は a1 の24日', K.avg(cm.gaps[4]) === 24 && cm.gaps[4].n === 1);
  const hb = row('病院・連携室');
  t('逆さの日付は数えない', hb.gaps[1].n === 0 && K.avg(hb.gaps[1]) === null);
  t('見学を飛ばした案件は見学→申込に入れない', cm.gaps[1].n === 1, cm.gaps[1]);
}

console.log('E 今止まっている');
{
  const list = [
    C({ id: 's1', stage: 'tour', stageDates: { inquiry: '2026-11-01', tour: '2026-12-05' } }),      // 7日ちょうど→入る
    C({ id: 's2', stage: 'tour', stageDates: { inquiry: '2026-11-01', tour: '2026-12-06' } }),      // 6日→入らない
    C({ id: 's3', stage: 'lost', stageDates: { inquiry: '2026-01-01' } }),                          // 見送り→入らない
    C({ id: 's4', stage: 'movedin', stageDates: { inquiry: '2026-01-01', movedin: '2026-02-01' } }), // 入居済→入らない
    C({ id: 's5', stage: 'applied', stageDates: { inquiry: '2025-01-01', applied: '2025-01-05' } }), // 期間の外でも数える
    C({ id: 's6', stage: 'inquiry', stageDates: {} }),                                               // 日付なし→別に
    C({ id: 's7', deleted: true, stage: 'tour', stageDates: { tour: '2025-01-01' } }),              // 削除→入らない
  ];
  const s = K.summarize(list, { from: '2026-12-01', to: '2026-12-12', today: '2026-12-12' });
  t('7日ちょうど・期間の外の案件は入り、6日・見送り・入居済・削除は入らない（2件）', s.total.stuck === 2, s.total);
  t('日付の無い進行中の案件は別に数える', s.total.stuckNoDate === 1 && s.stuckNoDate === 1);
}

console.log('E2 段階を戻した案件・先の日付（差分の審査 2026-12-12）');
{
  const list = [
    /* 契約済で入居の予定日だけ先に入っている → 入居に数えず、入居の日数にも入れない */
    C({ id: 'p1', stage: 'contracted', stageDates: { inquiry: '2026-11-01', tour: '2026-11-03', applied: '2026-11-05', contracted: '2026-11-20', movedin: '2026-12-25' } }),
    /* 契約まで進めてから申込へ戻した → 契約に数えない・止まっている日数は申込の日から */
    C({ id: 'p2', stage: 'applied', stageDates: { inquiry: '2026-11-02', applied: '2026-11-04', contracted: '2026-12-10' } }),
    /* 見送りで、先の日付が付いている → 先の段階は数えない */
    C({ id: 'p3', stage: 'lost', stageDates: { inquiry: '2026-11-06', tour: '2026-11-07', applied: '2027-01-05' } }),
  ];
  const s = K.summarize(list, { from: '2026-11-01', to: '2026-11-30', today: '2026-12-12' });
  t('入居の予定日・戻した後に残った日付・先の日付は進んだ数に入れない（3,3,2,1,0）', s.total.n.join(',') === '3,3,2,1,0', s.total.n);
  t('入居の予定日は日数に入れない', s.total.gaps[3].n === 0 && s.total.gaps[4].n === 0, s.total.gaps);
  t('戻した案件は申込の日から止まっている（p1 は契約から22日・p2 は申込から38日 → 2件）', s.total.stuck === 2 && K.reachedIdx(list[1], '2026-12-12') === 2);
  const s2 = K.summarize([C({ id: 'p4', stage: 'applied', stageDates: { inquiry: '2026-11-02', applied: '2026-11-04', contracted: '2026-12-10' } })], { from: '2026-11-01', to: '2026-11-30', today: '2026-12-12' });
  t('後ろに残った新しい日付で止まっている日数を短くしない', s2.total.stuck === 1);
}

console.log('E3 反証レビュー 2026-12-12');
{
  const s = K.summarize([C({ id: 'q1', stage: 'movedin', stageDates: { inquiry: '2026-11-01', movedin: '2026-11-30' } }), C({ id: 'q2', stage: 'movedin', stageDates: { movedin: '2026-11-10' } })], { from: '2026-11-01', to: '2026-11-30', today: '2026-12-12' });
  t('問い合わせの日が無い案件は問い合わせ→入居の日数に入れない（29日・1件）', K.avg(s.total.gaps[4]) === 29 && s.total.gaps[4].n === 1, s.total.gaps[4]);
  let ok = true, s2 = null;
  try { s2 = K.summarize([C({ id: 'q3', source: 'constructor', stageDates: { inquiry: '2026-11-03' } }), C({ id: 'q4', source: '__proto__', stage: 'tour', stageDates: { inquiry: '2025-01-01', tour: '2025-01-02' } }), C({ id: 'q5', source: 'toString', stageDates: { inquiry: '2026-11-04' } })], { from: '2026-11-01', to: '2026-11-30', today: '2026-12-12' }); K.renderTables(s2); } catch (e) { ok = false; }
  t('経路の名前が constructor・__proto__・toString でも落ちず、元の箱を汚さない', ok && s2 && s2.rows.length === 3 && s2.total.n[0] === 2 && ({}).stuck === undefined, s2 && s2.rows.map((r) => r.key));
}

console.log('F 経路の並び');
{
  t('画面の経路の順・知らない経路・未記入は最後', S.rows.map((r) => r.key).join('|') === 'ケアマネ紹介|病院・連携室|Web|見本の経路|' + K.NO_SOURCE, S.rows.map((r) => r.key));
  t('期間に案件が無い経路も止まっている案件があれば行を出す（Web）', row('Web') && row('Web').n[0] === 0 && row('Web').stuckNoDate === 1);
}

console.log('G 氏名を出さない・エスケープ');
{
  const bad = cands.map((c) => Object.assign({}, c, { name: '<b>見本氏名</b>', kana: 'みほんふりがな', phone: '000-9999-1234', sourceDetail: '見本紹介元' }));
  bad.push(C({ id: 'x9', source: '<img src=x onerror=alert(1)>', name: '見本氏名', stageDates: { inquiry: '2026-11-03' } }));
  const s = K.summarize(bad, { from: '2026-11-01', to: '2026-11-30', today: '2026-12-12' });
  const out = K.renderTables(s) + K.notes(s).join('') + JSON.stringify(s);
  t('氏名・ふりがな・電話・紹介元が出ない', !/見本氏名|みほんふりがな|000-9999|見本紹介元|見本居宅/.test(out));
  t('危険な文字の経路名はエスケープする', !/<img/.test(K.renderTables(s)) && /&lt;img src=x/.test(K.renderTables(s)));
  t('注記に日付なしの件数と数え方が出る', K.notes(S).some((x) => /1件は数えていません/.test(x)) && K.notes(S).some((x) => /月次ファネル/.test(x)));
  t('壊れた入力でも落ちない', K.summarize(null, {}).total.n.join(',') === '0,0,0,0,0' && K.summarize([null, 1, 'x', { stageDates: 'x' }], { from: '2026-01-01', to: '2026-12-31', today: '2026-12-12' }).noDate === 1);
}

console.log('H 画面');
{
  t('部品を読む（版の印つき）', /<script src="admission-kpi-calc\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?"><\/script>/.test(html));
  t('紙の見出しの部品を読む', /<script src="su-print\.js\?v=[^"]+"><\/script>/.test(html) && /<link rel="stylesheet" href="su-print\.css\?v=[^"]+">/.test(html));
  t('集計の画面に期間の選び方・指定の日・印刷のボタンがある', /id="akpPeriod"/.test(html) && /dateCellHtml\('akpFrom'/.test(html) && /dateCellHtml\('akpTo'/.test(html) && /id="akpPrint"/.test(html));
  /* 期間の日付の欄は、ほかの日付の欄と同じ部品（dateCellHtml・文字の欄＋カレンダー）で組む。type="date" を直書きすると和暦を打てない（反証: 非公開の admission_flow_test 2026-12-12） */
  t('期間の日付の欄に type="date" を直書きしない（和暦でも打てる部品で組む）', !/id="akp(From|To)"[^>]*type="date"|type="date"[^>]*id="akp(From|To)"/.test(html) && /function akpSyncDates_\(\)[\s\S]*?normalizeDateInput/.test(html));
  t('期間の選び方は決まった値だけ', ['m0', 'm1', 'm3', 'm6', 'fy', 'custom'].every((k) => new RegExp('<option value="' + k + '"').test(html)));
  t('紙の箱があり、印刷の時だけ出る', /<div id="printKpi"><\/div>/.test(html) && /#printKpi\.on \{ display: block !important; \}/.test(html));
  const fn = (html.match(/function renderKpiFunnel\(\)[\s\S]*?\n\}\n/) || [''])[0];
  const pf = (html.match(/function buildPrintKpi_\(\)[\s\S]*?\n\}\n/) || [''])[0] + (html.match(/function printKpi\(\)[\s\S]*?\n\}\n/) || [''])[0];
  t('新しい箱と紙は案件の札（氏名入り）を使わない', fn && pf && !/candCard|\.name\b|\.kana\b|sourceDetail/.test(fn + pf));
  t('紙は施設名と印刷日の印を持ち、施設情報の門を通る', /data-su-print-head="name date"/.test(pf) && /SUPrint\.facGate/.test(pf));
  t('期間の控えは決まった値だけを戻す', /var AKP_KEY = 'admf_kpi_period'/.test(html) && /AdmKpiCalc\.isPreset\(v\)/.test(html));
  t('期間の決まった値の確かめは元の名前（toString など）を通さない', K.isPreset('m6') && !K.isPreset('toString') && !K.isPreset('__proto__') && !K.isPreset(null));
  t('印刷は紙を出している間の二重押しで2回刷らない', /if \(box\.classList\.contains\('on'\)\) return;/.test(pf));
  t('新しい箱の例外で今までの集計を止めない', /try \{ renderKpiFunnel\(\); \} catch \(e\) \{ afNote_\(/.test(html));
  t('部品が読めない時は集計の箱に断りを出し、ほかの集計は今までどおり', /window\.AdmKpiCalc/.test(fn));
}

console.log('I 受入れ案内');
{
  const T = '2026-12-17';
  const C = [
    { id: 'a1', name: '架空 一郎', source: '受入れ案内', sourceDetail: '架空居宅', stage: 'contracted', stageDates: { inquiry: '2026-12-02', tour: '2026-12-05', applied: '2026-12-09', contracted: '2026-12-15' } },
    { id: 'a2', name: '架空 二郎', source: '受入れ案内', stage: 'tour', stageDates: { inquiry: '2026-11-10', tour: '2026-11-20' } },
    { id: 'a3', name: '架空 三郎', source: '受入れ案内', stage: 'inquiry', stageDates: { inquiry: '2026-09-30' } },
    { id: 'a4', name: '架空 四郎', source: '受入れ案内', stage: 'applied', deleted: true, stageDates: { inquiry: '2026-12-01', applied: '2026-12-03' } },
    { id: 'a5', name: '架空 五郎', source: 'Web', stage: 'inquiry', stageDates: { inquiry: '2026-12-03' } }
  ];
  const f = K.acceptFunnel(C, T);
  t('今月は経路「受入れ案内」だけ・削除は数えない', JSON.stringify(f.m0.n) === '[1,1,1,1]', f.m0);
  t('直近3か月（10月から）・9月の問い合わせは入らない', JSON.stringify(f.m3.n) === '[2,2,1,1]', f.m3);
  t('日付が読めない時は null', K.acceptFunnel(C, 'x') === null);
  t('答えに氏名・紹介元が入らない', !/架空|居宅/.test(JSON.stringify(f)));
  const sum = K.summarize(C, { from: '2026-12-01', to: T, today: T });
  t('段階ごとの集計に「受入れ案内」の行がそのまま並ぶ（電話の後・その他の前）', sum.rows.map((r) => r.key).join(',') === 'Web,受入れ案内', sum.rows.map((r) => r.key));
  t('経路の並びは画面の選択肢と同じ', K.SOURCE_ORDER.indexOf('受入れ案内') === K.SOURCE_ORDER.indexOf('電話') + 1 && K.SOURCE_ORDER[K.SOURCE_ORDER.length - 1] === 'その他');
  const src = (html.match(/var SOURCES = (\[[^\]]*\])/) || [])[1];
  t('画面の経路の選択肢に「受入れ案内」があり、今までの値はそのまま', src && JSON.stringify(eval(src)) === JSON.stringify(K.SOURCE_ORDER));
  const fn = (html.match(/function renderAcceptStats_\(\)[\s\S]*?\n\}\n/) || [''])[0];
  t('箱は案件の札・氏名・紹介元を使わない', fn && !/candCard|\.name\b|\.kana\b|sourceDetail/.test(fn));
  t('箱は刷った回数を同じ部品で読み、読むだけで書かない', /SOAccept/.test(fn) && /printedSum/.test(fn) && /localStorage\.getItem/.test(fn) && !/localStorage\.(setItem|removeItem)/.test(fn));
  t('箱は「受入れ相談の案内」の中（印刷しない箱）', /<div class="cd af-accept" id="afAccept">[\s\S]*?<div id="afAcceptOut"[\s\S]*?<\/div>\s*<!--[^\n]*-->\s*<\/div>/.test(html));
  const fl = (html.match(/function fld\(k, label, val, type, opts\) \{[\s\S]*?\n\}\n/) || [''])[0];
  const fldFn = new Function('esc', fl + '\nreturn fld;')((x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const o1 = fldFn('source', '経路', '受入れ案内', 'select', ['電話', 'その他']);
  t('選択肢に無い保存済みの経路は選んだ形で残る（保存で空にしない）', /<option selected>受入れ案内<\/option>/.test(o1) && (o1.match(/ selected/g) || []).length === 1, o1);
  const o2 = fldFn('source', '経路', '電話', 'select', ['電話', 'その他']);
  t('選択肢にある値はこれまでどおり（足す行なし）', (o2.match(/<option/g) || []).length === 3 && /<option selected>電話/.test(o2));
  t('選択肢に無い値もエスケープする', /&lt;b&gt;/.test(fldFn('source', '経路', '<b>', 'select', ['電話'])));
  t('戻った時・別のタブで刷った時に回数を描き直す', /addEventListener\('pageshow'[^\n]*renderAcceptStats_/.test(html) && /addEventListener\('storage'[^\n]*so_accept_printed[^\n]*renderAcceptStats_/.test(html));
  t('箱の例外で今までの集計を止めない', /try \{ renderAcceptStats_\(\); \} catch \(e\) \{ afNote_\(/.test(html));
}

console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
