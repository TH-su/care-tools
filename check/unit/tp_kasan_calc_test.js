/* tp_kasan_calc_test.js — 個別機能訓練計画書の「加算の要件」（月ごとの○×）の試験（2026-12-12 本人指示）
   実行: node check/unit/tp_kasan_calc_test.js
   守ること:
     A 要件の中身と出典は施設情報の trainingKasan から読む。出典・URL（https://）・確かめた日のどれかが無い・崩れている要件は「未確認」
     B 判定は期ごとの日付だけの要約（kp）で行い、×・記録待ち・未確認・確かめられない・作り直し待ち・先の月を分ける
     C メニューの札に数えるのは×だけ。数えられない時（作り直し待ちがいる・要件を1つも確かめていない）は鍵を書かない
     D メニューの札の文字「加算の要件×n」（鍵の無い前の控えは今までどおり・形が違えば出さない）
     E 画面は要件・氏名を textContent で出し、端末に残すのは見ていた月だけ。メニューの控えには人数だけ
     F 施設情報を貼る前の確かめ（facility-secret-check）も同じ読み方で崩れを止める
     G 算定できない見込みの単位・金額は、週間計画の事業所情報（報酬の表）の単位・単価から数え、コードに値を書かない。
       数えるのは×だけ。次の月に戻す期限は judge で確かめ、期限どおりに入れれば次の月は○になる。
       メニューの「今月このままだと失う額」は管理者・今月の控え・月の1〜7日の時だけ（2026-12-14 本人指示）
     H 評価の日と説明・同意の期限は judge と同じ物差し（期限の日までは×にせず、翌日から×）。担当の札は14日前・3日前・過ぎた。
       予定の一覧の CSV には氏名・番号・職員名を入れない。月の締めは2段で、×から○へ戻せた人数と金額を残し、書いた月は上書きしない（2026-12-16 本人指示）
   ★日付・氏名・番号はすべて架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const K = require(path.join(ROOT, 'tp-kasan-calc.js'));
const SAMPLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'facility-profile.sample.json'), 'utf8'));
const TPH = fs.readFileSync(path.join(ROOT, 'training-plan.html'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
const J = (o) => JSON.stringify(o);
const clone = (o) => JSON.parse(J(o));
const TODAY = '2026-12-12';
const REQS = K.reqsOf(SAMPLE.trainingKasan, TODAY);
const ST = (res) => K.IDS.map((id) => res[id].st).join(',');

(async () => {
  console.log('\n— A. 要件の中身と出典の読み方 —');
  t('見本の4要件はそろって確かめ済み（崩れ0件）', REQS.items.every((i) => i.verified) && REQS.bad.length === 0 && REQS.items.map((i) => i.id).join() === 'plan,review,consent,record', REQS);
  t('見本の出典は厚労省の一次資料（mhlw.go.jp の https）と確かめた日', REQS.items.every((i) => /^https:\/\/www\.mhlw\.go\.jp\//.test(i.url) && /^\d{4}-\d{2}-\d{2}$/.test(i.checkedOn)), REQS.items.map((i) => i.url));
  t('加算の名前を読む', REQS.name === '個別機能訓練加算（1）イ', REQS.name);
  const none = K.reqsOf(null, TODAY);
  t('施設情報に書いていない時は全部未確認・崩れとはしない', none.items.every((i) => !i.verified) && none.bad.length === 0 && none.items[0].label === '訓練計画の作成', none);
  const noUrl = clone(SAMPLE.trainingKasan); delete noUrl.items.consent.url;
  const r1 = K.reqsOf(noUrl, TODAY);
  t('URL の無い要件だけ未確認・崩れとして知らせる（ほかは確かめ済み）', !r1.items[2].verified && r1.items[0].verified && r1.bad.length === 1 && /items\.consent/.test(r1.bad[0].where), r1);
  const httpUrl = clone(SAMPLE.trainingKasan); httpUrl.items.plan.url = 'http://www.mhlw.go.jp/x';
  t('https:// でない URL は未確認', !K.reqsOf(httpUrl, TODAY).items[0].verified, '');
  const jsUrl = clone(SAMPLE.trainingKasan); jsUrl.items.plan.url = 'javascript:alert(1)';
  t('javascript: の住所は未確認（リンクにしない）', !K.reqsOf(jsUrl, TODAY).items[0].verified, '');
  const futureChk = clone(SAMPLE.trainingKasan); futureChk.items.review.checkedOn = '2027-01-01';
  t('確かめた日が今日より先なら未確認', !K.reqsOf(futureChk, TODAY).items[1].verified, '');
  const noChk = clone(SAMPLE.trainingKasan); noChk.items.record.checkedOn = '';
  t('確かめた日が空なら未確認', !K.reqsOf(noChk, TODAY).items[3].verified, '');
  const noItem = clone(SAMPLE.trainingKasan); delete noItem.items.review;
  const r2 = K.reqsOf(noItem, TODAY);
  t('書いていない要件は未確認（崩れとはしない）', !r2.items[1].verified && r2.bad.length === 0, r2);
  const unk = clone(SAMPLE.trainingKasan); unk.items.extra = { rule: 'x' }; unk.foo = 1;
  t('知らない要件・項目は崩れとして知らせる', K.reqsOf(unk, TODAY).bad.length === 2, K.reqsOf(unk, TODAY).bad);
  t('かたまりでない時は崩れ・全部未確認', K.reqsOf([1, 2], TODAY).bad.length === 1 && K.reqsOf([1, 2], TODAY).items.every((i) => !i.verified), '');
  const ltLabel = clone(SAMPLE.trainingKasan); ltLabel.items.plan.label = '<b>x</b>';
  t('名前に < > のある要件は未確認', !K.reqsOf(ltLabel, TODAY).items[0].verified, '');

  console.log('\n— B. 要約（kp）と1か月の判定 —');
  const plans = [
    { planDate: '2026-09-01', nextDue: '2026-12-01', visitDate: '2026-08-28', explained: { date: '2026-09-01' }, signature: { receivedOn: '2026-09-03' }, status: 'printed' },
    { planDate: '2026-06-01', nextDue: '', visitDate: '', explained: { date: '' }, signature: { receivedOn: '' }, status: 'signed' },
    { planDate: '', nextDue: '' }
  ];
  const kp = K.kpOf(plans, (p) => p.nextDue || '2026-09-01');
  t('kp は作成日の順・日付と署名の有無だけ（作成日の無い期は入れない）', J(kp) === J([['2026-06-01', '2026-09-01', '', '', 1, ''], ['2026-09-01', '2026-12-01', '2026-08-28', '2026-09-01', 1, '']]), kp);
  t('kpOk は形の正しい並びだけ', K.kpOk(kp) && K.kpOk([]) && !K.kpOk(undefined) && !K.kpOk([['2026-01-01', '', '', '', 2]]) && !K.kpOk([['x', '', '', '', 1]]) && !K.kpOk([['2026-01-01', 'abc', '', '', 0]]), '');

  const dup = [
    { planDate: '2026-09-01', nextDue: '2026-12-01', visitDate: '2026-08-28', explained: { date: '2026-09-01' }, signature: { receivedOn: '2026-09-03' }, status: 'signed' },
    { planDate: '2026-09-01', nextDue: '2026-12-01', visitDate: '', explained: { date: '' }, signature: { receivedOn: '' }, status: 'draft' }
  ];
  const dkp1 = K.kpOf(dup, (p) => p.nextDue), dkp2 = K.kpOf(dup.slice().reverse(), (p) => p.nextDue);
  t('同じ作成日の期は1つにまとめ、並びの順で結果が変わらない', J(dkp1) === J(dkp2) && dkp1.length === 1 && J(dkp1[0]) === J(['2026-09-01', '2026-12-01', '2026-08-28', '2026-09-01', 1, '']), [dkp1, dkp2]);

  const good = [['2026-09-01', '2026-12-01', '2026-08-28', '2026-09-01', 1]];
  /* 反証レビュー（2026-12-12）の場面 */
  t('居宅訪問日が1年前の期は 見直し×', K.judge([['2026-10-01', '2027-01-01', '2025-09-01', '2026-10-01', 1]], '2026-11', TODAY, REQS).review.st === 'ng', '');
  t('居宅訪問日が作成日より後の期は 見直し×', K.judge([['2026-06-01', '2026-09-01', '2026-11-30', '2026-06-01', 1]], '2026-07', TODAY, REQS).review.st === 'ng', '');
  t('説明日がその月より後の期は その月の説明と同意×', K.judge([['2026-06-01', '2026-09-01', '2026-05-28', '2026-11-30', 1]], '2026-07', TODAY, REQS).consent.st === 'ng', '');
  const retroKp = K.kpOf([{ planDate: '2026-03-01', visitDate: '2026-02-25', explained: { date: '2026-03-01' }, status: 'signed', audit: { retro: true, createdAt: '2026-12-01T10:00:00+09:00' } }], () => '2026-06-01');
  t('後から作った計画は実際に作った日を要約に持つ', retroKp.length === 1 && retroKp[0][5] === '2026-12-01', retroKp);
  t('後から作った計画は、作った日より前の月を 計画の作成× にする', K.judge(retroKp, '2026-04', TODAY, REQS).plan.st === 'ng' && /後から作った/.test(K.judge(retroKp, '2026-04', TODAY, REQS).plan.why), K.judge(retroKp, '2026-04', TODAY, REQS));
  t('期限どおりに作った計画は6つ目が空', K.kpOf([{ planDate: '2026-03-01', audit: { retro: false, createdAt: '2026-03-01T10:00:00+09:00' } }], () => '')[0][5] === '', '');
  t('6つ目が日付でない要約は受け取らない', !K.kpOk([['2026-03-01', '', '', '', 0, 'x']]) && K.kpOk([['2026-03-01', '', '', '', 0, '']]), '');
  t('見直しの期限は手で上書きした次回期限ではなく作成日から数える（画面の作り）', /TPKasan\.kpOf\(plans, function \(p\) \{ return TP\.nextDueOf\(p\.planDate, st\.dueRule\); \}\)/.test(fs.readFileSync(path.join(ROOT, 'training-plan.html'), 'utf8')), '');
  t('一覧の情報が読めない時は表を出さない（全員を計画なしと取り違えない）', /if \(!IDX_OK\) \{ banner\(bn, 'err', '一覧の情報を読み込めていません。[^']*'\); return; \}/.test(fs.readFileSync(path.join(ROOT, 'training-plan.html'), 'utf8')), '');
  const before1 = K.judge(good, '2026-06', TODAY, REQS);
  t('最初の計画より前の過ぎた月は○×を付けない（—）', ST(before1) === 'na,na,na,na' && /最初の計画/.test(before1.plan.why), before1);
  t('計画が1つも無い方の過ぎた月も○×を付けない（—・利用していたかが分からない）', ST(K.judge([], '2026-06', TODAY, REQS)) === 'na,na,na,na', K.judge([], '2026-06', TODAY, REQS));
  t('計画が1つも無い方は今月は 計画の作成×', K.judge([], '2026-12', TODAY, REQS).plan.st === 'ng', '');
  t('今月は最初の計画の前でも 計画の作成×', K.judge([['2026-12-20', '2027-03-20', '', '', 0]], '2026-12', TODAY, REQS).plan.st === 'ng', '');
  t('計画のある月はそろえば ○○○—', ST(K.judge(good, '2026-11', TODAY, REQS)) === 'ok,ok,ok,na', K.judge(good, '2026-11', TODAY, REQS));
  const dec = K.judge(good, '2026-12', TODAY, REQS);
  t('次回の期限（12/1）を過ぎた日がある月は 見直し×', dec.review.st === 'ng' && /12\/1/.test(dec.review.why), dec);
  t('今月は今日までで見る（期限が今日より後なら×にしない）', K.judge([['2026-10-01', '2026-12-31', '2026-09-28', '2026-10-01', 1]], '2026-12', TODAY, REQS).review.st === 'ok', '');
  const nov2 = [['2026-09-01', '2026-12-01', '2026-08-28', '2026-09-01', 1], ['2026-12-01', '2027-03-01', '2026-11-28', '2026-12-01', 1]];
  t('期限の日に次の期を作っていれば見直し○', K.judge(nov2, '2026-12', TODAY, REQS).review.st === 'ok', K.judge(nov2, '2026-12', TODAY, REQS));
  const noPlan = K.judge([], '2026-12', TODAY, REQS);
  t('計画が無い方は 計画× で、見直し・説明は「確かめられない」', ST(noPlan) === 'ng,na,na,na', noPlan);
  t('居宅訪問日の無い期は 見直し×', K.judge([['2026-09-01', '2026-12-01', '', '2026-09-01', 1]], '2026-11', TODAY, REQS).review.st === 'ng', '');
  t('最初の期を月の途中で作った月は、作る前の日を見直し×にしない', K.judge([['2026-11-15', '2027-02-15', '2026-11-10', '2026-11-15', 1]], '2026-11', TODAY, REQS).review.st === 'ok', '');
  const noEx = K.judge([['2026-09-01', '2026-12-01', '2026-08-28', '', 1]], '2026-11', TODAY, REQS);
  t('説明日の無い期は 説明と同意×（理由に「説明日」）', noEx.consent.st === 'ng' && /説明日/.test(noEx.consent.why), noEx);
  const noSig = K.judge([['2026-09-01', '2026-12-01', '2026-08-28', '2026-09-01', 0]], '2026-11', TODAY, REQS);
  t('家族の署名の受け取りが無い期は 説明と同意×', noSig.consent.st === 'ng' && /署名/.test(noSig.consent.why), noSig);
  const fresh = K.judge([['2026-12-05', '2027-03-05', '2026-12-01', '', 0]], '2026-12', TODAY, REQS);
  t('作成から14日の間は ×にせず 記録待ち', fresh.consent.st === 'pend' && fresh.plan.st === 'ok', fresh);
  const old = K.judge([['2026-11-01', '2027-02-01', '2026-10-28', '', 0]], '2026-12', TODAY, REQS);
  t('14日を過ぎたら 説明と同意×', old.consent.st === 'ng', old);
  t('先の月は判定しない', ST(K.judge(good, '2027-01', TODAY, REQS)) === 'future,future,future,future', '');
  t('要約の無い方（前の版が書いた行）は作り直し待ち（訓練の記録は確かめられない）', ST(K.judge(undefined, '2026-11', TODAY, REQS)) === 'wait,wait,wait,na', K.judge(undefined, '2026-11', TODAY, REQS));
  t('訓練の記録はこの画面では確かめられない（材料が無い）', K.judge(good, '2026-11', TODAY, REQS).record.st === 'na', '');
  t('施設情報に要件が無い時は、材料が×でも全部「未確認」', ST(K.judge([], '2026-11', TODAY, none)) === 'unk,unk,unk,unk', '');
  t('確かめていない要件だけ「未確認」（ほかは判定する）', ST(K.judge([], '2026-12', TODAY, r1)) === 'ng,na,unk,na', K.judge([], '2026-12', TODAY, r1));
  t('月の形が違えば判定しない', ST(K.judge(good, '2026-13', TODAY, REQS)) === 'na,na,na,na', '');

  console.log('\n— C. 一覧と札の人数 —');
  const rows = [
    { masterId: 'R9001', name: '架空 一郎', kana: 'かくう いちろう', kp: good },
    { masterId: 'R9002', name: '架空 二郎', kana: 'かくう じろう', kp: [] },
    { masterId: 'R9003', name: '架空 三郎', kana: 'かくう さぶろう', kp: [['2026-11-01', '2027-02-01', '2026-10-28', '', 0]] }
  ];
  const tb = K.monthTable(rows, '2026-12', TODAY, REQS);
  t('×のある方（計画なし・見直し期限切れ・説明なし）を数え、×の方を先に並べる', tb.ng === 3 && tb.n === 3 && tb.rows.every((r) => r.ng), tb.rows.map((r) => r.name));
  const tb2 = K.monthTable(rows, '2026-11', TODAY, REQS);
  t('11月は 説明なしの方の1名（計画が1つも無い方の過ぎた月は—で数えない）', tb2.ng === 1 && tb2.rows[0].masterId === 'R9003' && tb2.rows[0].ng, tb2.rows.map((r) => [r.masterId, r.ng]));
  t('札の人数は今月の×のある方の数', K.menuCount(rows, TODAY, REQS) === 3, K.menuCount(rows, TODAY, REQS));
  t('作り直し待ちの方がいる時は札の人数を出さない（null）', K.menuCount(rows.concat([{ masterId: 'R9004', name: '架空 四郎', kp: undefined }]), TODAY, REQS) === null, '');
  t('要件を1つも確かめていない時は札の人数を出さない（null）', K.menuCount(rows, TODAY, none) === null, '');
  t('今日が読めない時は出さない（null）', K.menuCount(rows, '2026/12/12', REQS) === null, '');
  t('誰も×が無ければ 0', K.menuCount([rows[0]].map((r) => Object.assign({}, r, { kp: [['2026-10-01', '2027-01-01', '2026-09-28', '2026-10-01', 1]] })), TODAY, REQS) === 0, '');
  t('選べる月は今月から24か月前まで（年をまたぐ）', J(K.monthChoices(TODAY, 24).slice(0, 2)) === J(['2026-12', '2026-11']) && K.monthChoices(TODAY, 24).length === 24 && K.monthChoices(TODAY, 24)[23] === '2025-01', K.monthChoices(TODAY, 24));

  console.log('\n— D. メニューの札の文字 —');
  const B = INDEX.indexOf('DUE_TEXT_BEGIN'), E = INDEX.indexOf('/* DUE_TEXT_END */');
  const box = {};
  vm.createContext(box);
  vm.runInContext(INDEX.slice(INDEX.indexOf('function dueText', B), E) + '\nthis.dueText = dueText;', box);
  const base = { v: 1, at: TODAY, overdue: 0, warn: 0, none: 0 };
  t('kx が1以上なら「加算の要件×n」', box.dueText(J(Object.assign({}, base, { kx: 2 })), TODAY, '') === '加算の要件×2（12/12時点）', box.dueText(J(Object.assign({}, base, { kx: 2 })), TODAY, ''));
  t('期限の件数と並べる', box.dueText(J(Object.assign({}, base, { overdue: 1, kx: 3 })), TODAY, '') === '超過1・加算の要件×3（12/12時点）', '');
  t('kx が0なら今と同じ見た目（何も出さない）', box.dueText(J(Object.assign({}, base, { kx: 0 })), TODAY, '') === '', '');
  t('鍵の無い前の控えは今までどおり', box.dueText(J(Object.assign({}, base, { warn: 1 })), TODAY, '') === '要注意1（12/12時点）', '');
  t('kx の形が違えば全部出さない', box.dueText(J(Object.assign({}, base, { overdue: 1, kx: '2' })), TODAY, '') === '' && box.dueText(J(Object.assign({}, base, { overdue: 1, kx: 1.5 })), TODAY, '') === '' && box.dueText(J(Object.assign({}, base, { overdue: 1, kx: -1 })), TODAY, '') === '', '');

  console.log('\n— E. 画面の作り（字面） —');
  const kz = TPH.slice(TPH.indexOf('function kasanReqs'), TPH.indexOf('function cell(label, text)'));
  t('判定の部品を読み込む（版つき）', /<script src="tp-kasan-calc\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?"><\/script>/.test(TPH), '');
  t('下のナビに「加算」・画面の一覧に scr-kasan', /data-scr="scr-kasan">加算<\/button>/.test(TPH) && /var SCREENS = \[[^\]]*'scr-kasan'/.test(TPH), '');
  t('見ていた月は選べる月の中の値だけ復元する（tp_kasanYm）', /kasanYm: 'tp_kasanYm'/.test(TPH) && /lsGet\(LS\.kasanYm, ch, ch\[0\] \|\| ''\)/.test(kz), '');
  t('加算の要件の描画は innerHTML を使わない（氏名・要件の文は textContent）', kz.length > 1000 && !/innerHTML/.test(kz), kz.length);
  t('出典のリンクは別のタブ・noopener', /'rel', 'noopener noreferrer'/.test(kz), '');
  t('一覧の情報の行に要約 kp を足す（日付だけ）', /kp: window\.TPKasan \? TPKasan\.kpOf\(plans,/.test(TPH), '');
  t('要約だけが無い行は、壊れた行と別の枠（KP_HEAL_MAX）で起動時に直す', /function idxKpMissing\(r\)/.test(TPH) && /kpIds = kpIds\.slice\(0, KP_HEAL_MAX\)/.test(TPH), '');
  t('要約だけの行が読めなくても「未更新」に数えない（メニューの期限の札を止めない）', /if \(!kpOnly\[id\]\) failIds\.push\(id\)/.test(TPH) && !/TPKasan\.kpOk\(r\.kp\)\) return true/.test(TPH), '');
  t('自己修復は、読んだ後にほかの端末が直した行を上書きしない', /if \(JSON\.stringify\(idx\.rows\[id\]\) === before\[id\]\) \{ idx\.rows\[id\] = fixed\[id\]; done\.push\(id\); \}/.test(TPH), '');
  t('自己修復の知らせの件数は、本当に置き換えた行だけ数える', /return done\.filter\(function \(id\) \{ return !kpOnly\[id\]; \}\)\.length;/.test(TPH), '');
  const save = TPH.slice(TPH.indexOf('function saveMenuDue'), TPH.indexOf('function saveMenuDue') + 1100);
  t('メニューの控えへは期限の件数を書く時だけ人数（kx）を足す', /if \(sum\) \{ kasanToSum\(sum, list, today\); localStorage\.setItem\(MENU_DUE_KEY, JSON\.stringify\(sum\)\); \}/.test(save), '');
  t('人数は施設情報を読めた時だけ・数えられない時は足さない', /if \(!window\.TPKasan \|\| !kasanFacOk\(\)\) return;/.test(kz) && /if \(typeof n === 'number'\) sum\.kx = n;/.test(kz), '');
  t('施設情報の控えが前の版でこの塊を知らない時は「書いていない」と取り違えない（sectionKnown）', /SUFacility\.sectionKnown\(TPKasan\.SECTION\)/.test(kz), '');
  t('対象は一覧と同じ在籍デイ利用者（baseRows を scope day）', /TP\.buildAlerts\(baseRows\(\), \{[^}]*scope: 'day'/.test(kz), '');
  t('施設情報の読み口に trainingKasan の塊がある', /trainingKasan: function \(p\) \{ return p\.trainingKasan; \}/.test(fs.readFileSync(path.join(ROOT, 'su-facility.js'), 'utf8')), '');
  t('公開の許可に tp-kasan-calc.js がある', /^!\/tp-kasan-calc\.js$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')), '');

  console.log('\n— F. 施設情報を貼る前の確かめ —');
  const { checkFacilityProfile: check } = await import(path.join(ROOT, 'check', 'facility-secret-check.mjs'));
  const SRC = fs.readFileSync(path.join(ROOT, 'facility-profile.sample.json'), 'utf8');
  const withTk = (v) => { const p = JSON.parse(SRC); p.trainingKasan = v; return check(JSON.stringify(p), SRC); };
  const has = (r, re) => r.errors.some((e) => re.test(e));
  t('正しい trainingKasan では止めない', !has(withTk(clone(SAMPLE.trainingKasan)), /trainingKasan/), withTk(clone(SAMPLE.trainingKasan)).errors);
  t('URL の崩れた要件は止める', has(withTk(httpUrl), /trainingKasan\.items\.plan/), withTk(httpUrl).errors);
  t('かたまりでない時は止める', has(withTk('x'), /^trainingKasan/), withTk('x').errors);
  t('null も止める', has(withTk(null), /^trainingKasan/), withTk(null).errors);
  const future = clone(SAMPLE.trainingKasan); future.items.plan.checkedOn = '2999-01-01';
  t('確かめた日が先の日付の要件は止める（画面と同じく今日で見る）', has(withTk(future), /trainingKasan\.items\.plan/), withTk(future).errors);

  console.log('\n— G. 算定できない見込みと次の月に戻す期限 —');
  const SRC_CALC = fs.readFileSync(path.join(ROOT, 'tp-kasan-calc.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  t('計算の部品に加算の単位・地域区分の単価の値を書いていない（56・76・20・10.27・10.00 など）', !/[^\w.](56|76|10\.27|10\.00|10\.84|11\.40|11\.8)[^\w.]/.test(SRC_CALC), '');
  /* 架空の報酬の表（実在の値と違う値で、表から読んでいることを確かめる） */
  const DATA = { office: { unitPrice: 10.5, daycareAddons: { indvTraining: 30, nursingKasan: 10 } }, rateMaster: { unitPrice: 11 } };
  const RATE = K.rateOf(DATA, null);
  t('単位・単価・処遇改善の率を事業所情報から読む', RATE.ok && RATE.units === 30 && RATE.price === 10.5 && RATE.kaizen === 10, RATE);
  t('事業所情報に単価が無ければ報酬マスタ、無ければ施設情報の既定', K.rateOf({ office: { daycareAddons: { indvTraining: 30 } }, rateMaster: { unitPrice: 11 } }).price === 11 &&
    K.rateOf({ office: { daycareAddons: { indvTraining: 30 } } }, 9.5).price === 9.5, '');
  t('単価がどこにも無い時は出さない（既定の値で埋めない）', K.rateOf({ office: { daycareAddons: { indvTraining: 30 } } }, null).ok === false, '');
  t('加算が「なし」（0）・単位の形が違う・処遇改善の率が崩れている時は出さない', K.rateOf({ office: { unitPrice: 10, daycareAddons: { indvTraining: 0 } } }).ok === false &&
    K.rateOf({ office: { unitPrice: 10, daycareAddons: { indvTraining: '30' } } }).ok === false &&
    K.rateOf({ office: { unitPrice: 10, daycareAddons: { indvTraining: 30, nursingKasan: 'x' } } }).ok === false &&
    K.rateOf(null).ok === false && K.rateOf({}).ok === false, '');
  t('処遇改善の率を書いていなければ 0', K.rateOf({ office: { unitPrice: 10, daycareAddons: { indvTraining: 30 } } }).kaizen === 0, '');
  const EVS = [{ serviceType: 'daycare', dayOfWeek: 0, startTime: '09:30', endTime: '15:30' }, { serviceType: 'daycare', dayOfWeek: 0, startTime: '16:00', endTime: '17:00' },
    { serviceType: 'daycare', dayOfWeek: 4, startTime: '09:30', endTime: '15:30' }, { serviceType: 'daycare', dayOfWeek: 2, startTime: '10:00', endTime: '09:00' },
    { serviceType: 'visit', dayOfWeek: 1, startTime: '09:00', endTime: '09:30' }, { serviceType: 'daycare', dayOfWeek: 7, startTime: '09:00', endTime: '10:00' }];
  t('通所の曜日はデイの予定だけ・時刻の崩れた予定と曜日の外の値は数えない・同じ曜日は1つ', J(K.dowsOf(EVS)) === J([0, 4]), K.dowsOf(EVS));
  const MWF = [0, 2, 4];
  t('2026年12月の月・水・金は13日、12/11からは9日', K.useDays('2026-12', MWF) === 13 && K.useDays('2026-12', MWF, '2026-12-11') === 9, [K.useDays('2026-12', MWF), K.useDays('2026-12', MWF, '2026-12-11')]);
  const KP_OVER = [['2026-08-01', '2026-12-10', '2026-07-30', '2026-08-01', 1]];   /* 見直しの期限 12/10 を過ぎた方 */
  const cOver = K.projOf(KP_OVER, '2026-12', '2026-12-14', REQS);
  t('見直しの期限を過ぎた×は期限の翌日から（今月は月末まで今の記録のままと見なす）', cOver.review.st === 'ng' && cOver.review.from === '2026-12-11' && J(cOver.review.ranges) === J([['2026-12-11', '2026-12-31']]), cOver.review);
  const L1 = K.lossOf(cOver, '2026-12', MWF, RATE);
  /* 30単位×9日＝270・処遇改善 270×10%＝27・計297単位×10.5円＝3118.5 → 3118円（円未満切り捨て） */
  t('単位×日数＋処遇改善の単位、金額は単価を掛けて円未満切り捨て', L1 && L1.ok && L1.days === 9 && L1.units === 270 && L1.kaizenUnits === 27 && L1.total === 297 && L1.yen === 3118 && L1.from === '2026-12-11', L1);
  /* 処遇改善の単位は、率を掛けて小数点以下を四捨五入（請求と同じ端数・本人指示 2027-01-02・前は切り捨て）。金額の円未満は切り捨てのまま。
     どれも9日（cOver）・架空の単位と率。期待値は手計算:
       .5 ちょうど: 12単位×9日＝108・108×12.5%＝13.5 → 14・計122単位×10.5円＝1281円
       .49:        14単位×9日＝126・126×11.5%＝14.49 → 14・計140単位×10.5円＝1470円
       .51:        13単位×9日＝117・117×3%＝3.51 → 4・計121単位×10.5円＝1270.5 → 1270円（円未満は切り捨て・四捨五入なら1271）
       .5 ちょうど（素直に掛けると浮動小数で 310.49999999999994 になる組み合わせ）: 375単位×9日＝3375・3375×9.2%＝310.5 → 311・計3686単位×10円＝36860円 */
  const rnd = (u, k, price) => K.lossOf(cOver, '2026-12', MWF, { ok: true, units: u, price: price, kaizen: k });
  const RB = [rnd(12, 12.5, 10.5), rnd(14, 11.5, 10.5), rnd(13, 3, 10.5), rnd(375, 9.2, 10)];
  t('処遇改善の単位は四捨五入: .5 ちょうどは切り上げ', RB[0].ok && RB[0].units === 108 && RB[0].kaizenUnits === 14 && RB[0].total === 122 && RB[0].yen === 1281, RB[0]);
  t('処遇改善の単位は四捨五入: .49 は切り捨て', RB[1].ok && RB[1].units === 126 && RB[1].kaizenUnits === 14 && RB[1].total === 140 && RB[1].yen === 1470, RB[1]);
  t('処遇改善の単位は四捨五入: .51 は切り上げ・金額の円未満は切り捨てのまま', RB[2].ok && RB[2].units === 117 && RB[2].kaizenUnits === 4 && RB[2].total === 121 && RB[2].yen === 1270, RB[2]);
  t('処遇改善の単位は四捨五入: 浮動小数で .5 を下回る組み合わせでも切り上げ', RB[3].ok && RB[3].units === 3375 && RB[3].kaizenUnits === 311 && RB[3].total === 3686 && RB[3].yen === 36860, RB[3]);
  t('処遇改善の率が 0 なら足さない', (() => { const r = rnd(12, 0, 10.5); return r.ok && r.kaizenUnits === 0 && r.total === 108 && r.yen === 1134; })(), '');
  const cNoPlan = K.projOf([], '2026-12', '2026-12-14', REQS);
  const L2 = K.lossOf(cNoPlan, '2026-12', MWF, RATE);
  t('計画の無い方の今月は月の初日から全部（このままの見込み＝先の日も数える）', L2.ok && L2.days === 13 && L2.from === '2026-12-01', L2);
  const kpDone = KP_OVER.concat([['2026-12-12', '2027-03-12', '2026-12-10', '2026-12-12', 1]]);
  const LD = K.lossOf(K.projOf(kpDone, '2026-12', '2026-12-14', REQS), '2026-12', MWF, RATE);
  /* 12/12 に新しい期を作った方は、古い期の期限切れの日（12/11〜12/11）だけ＝金曜1日・30＋3単位×10.5＝346円 */
  t('月の途中で新しい期を作った方は、新しい期が受け持つ日を数えない', LD && LD.ok && LD.days === 1 && LD.from === '2026-12-11' && LD.to === '2026-12-11' && LD.yen === 346, LD);
  const KP_NOV = [['2026-08-01', '2026-11-05', '2026-07-30', '2026-08-01', 1], ['2026-11-10', '2027-02-10', '2026-11-08', '2026-11-10', 1]];
  const LN = K.lossOf(K.projOf(KP_NOV, '2026-11', '2026-12-14', REQS), '2026-11', MWF, RATE);
  t('過ぎた月も、期限切れから新しい期の前日まで（11/6〜11/9 の金・月の2日）', LN && LN.ok && LN.days === 2 && LN.from === '2026-11-06' && LN.to === '2026-11-09', LN);
  const KP_MID = [['2026-09-20', '2026-12-20', '2026-09-18', '2026-09-20', 1]];   /* 今日（12/14）はまだ○・期限 12/20 */
  const cMidNow = K.judge(KP_MID, '2026-12', '2026-12-14', REQS), LM = K.lossOf(K.projOf(KP_MID, '2026-12', '2026-12-14', REQS), '2026-12', MWF, RATE);
  t('今日はまだ○でも、今月の途中で期限が切れる方は「このままだと」の見込みに入る（12/21〜の5日）', cMidNow.review.st === 'ok' && LM && LM.ok && LM.days === 5 && LM.from === '2026-12-21' && LM.yen === 1732, [cMidNow.review, LM]);
  t('要支援・事業対象者の方は数えない（0円・数えた扱い）', K.lossOf(cOver, '2026-12', MWF, RATE, '要支援2').skip === true && K.lossOf(cOver, '2026-12', MWF, RATE, '事業対象者').yen === 0, '');
  t('介護度が分からない方は数えられない・全角の数字の要介護は数える', K.lossOf(cOver, '2026-12', MWF, RATE, '').ok === false && K.lossOf(cOver, '2026-12', MWF, RATE, '要介護３').yen === 3118, '');
  t('×の無い月は数えない（null）', K.lossOf(K.judge([['2026-11-01', '2027-02-01', '2026-10-30', '2026-11-01', 1]], '2026-12', '2026-12-14', REQS), '2026-12', MWF, RATE) === null, '');
  const cPend = K.judge([['2026-12-05', '2027-03-05', '2026-12-03', '', 0]], '2026-12', '2026-12-14', REQS);
  t('記録待ち（△）は金額にしない', cPend.consent.st === 'pend' && K.lossOf(cPend, '2026-12', MWF, RATE) === null, cPend.consent);
  const pPend = K.projOf([['2026-12-05', '2027-03-05', '2026-12-03', '', 0]], '2026-12', '2026-12-14', REQS);
  t('画面の道（projOf）でも、今日の記録待ち（△）は月末で×にせず金額にしない', pPend.consent.st === 'pend' && K.lossOf(pPend, '2026-12', MWF, RATE, '要介護1') === null, pPend.consent);
  const KP_AB = [['2026-09-15', '2026-12-15', '2026-09-13', '', 0], ['2026-12-10', '2027-03-10', '2026-12-08', '', 0]];
  const nAB = K.judge(KP_AB, '2026-12', '2026-12-14', REQS), pAB = K.projOf(KP_AB, '2026-12', '2026-12-14', REQS);
  t('古い期の同意が×で新しい期が記録待ちの時、記録待ちの期の日（12/10〜）は見込みに入れない', nAB.consent.st === 'ng' && pAB.consent.st === 'ng' &&
    pAB.consent.ranges.length === 1 && pAB.consent.ranges[0][0] === '2026-12-01' && pAB.consent.ranges[0][1] === '2026-12-09', pAB.consent);
  const pMid = K.projOf(KP_MID, '2026-12', '2026-12-14', REQS);
  t('今日は○で月末までに×になる要件には soon の印と理由が付く・今日から×の要件には付かない', pMid.review.st === 'ng' && pMid.review.soon === true && !!pMid.review.why &&
    !K.projOf(KP_OVER, '2026-12', '2026-12-14', REQS).review.soon, pMid.review);
  t('介護度「自立」の方は数えない（0円・数えた扱い・メニューの額を止めない）', K.lossOf(cOver, '2026-12', MWF, RATE, '自立').skip === true, '');
  const KP_D30 = [['2026-09-30', '2026-12-30', '2026-09-28', '2026-09-30', 1]], L0 = K.lossOf(K.projOf(KP_D30, '2026-12', '2026-12-14', REQS), '2026-12', [0], RATE, '要介護1');
  t('範囲に通所の日が1日も無い時は 0日・0円（行は消さず、次の月の期限は出せる）', L0 && L0.ok === true && L0.days === 0 && L0.yen === 0 &&
    K.restoreBy(KP_D30, '2026-12', [0], '2026-12-14', REQS).ok === false, L0);
  t('画面は 0日の時に金額の行を出さず、合計と「月末までに×になる方」には数えない', /else if \(!L\.days\) d\.appendChild/.test(kz) && /else if \(L\.days > 0\) \{ lossYen \+= L\.yen; lossN\+\+; if \(!r\.ng\) soonN\+\+; \}/.test(kz), '');
  t('未確認・作り直し待ちは金額にしない', K.lossOf(K.judge([], '2026-12', '2026-12-14', K.reqsOf(null, TODAY)), '2026-12', MWF, RATE) === null &&
    K.lossOf(K.judge(undefined, '2026-12', '2026-12-14', REQS), '2026-12', MWF, RATE) === null, '');
  t('報酬の表が読めない・曜日が分からない時は数えられないと返す', K.lossOf(cOver, '2026-12', MWF, { ok: false, why: 'x' }).ok === false && K.lossOf(cOver, '2026-12', null, RATE).ok === false && K.lossOf(cOver, '2026-12', [], RATE).ok === false, '');
  const R1 = K.restoreBy(KP_OVER, '2026-12', [0], '2026-12-14', REQS);
  /* 2027年1月の最初の月曜は 1/4 → 評価の日（居宅訪問と計画の見直し）1/1・同意の日 1/4 */
  t('見直しの×は、評価の日を次の月の1日・同意の日を次の月の最初の利用日で出す', R1 && !R1.ok && R1.nextYm === '2027-01' && R1.consentBy === '2027-01-04' && R1.evalBy === '2027-01-01' && R1.firstKnown && !R1.past, R1);
  const fixed = KP_OVER.concat([[R1.evalBy, '2027-04-03', R1.evalBy, R1.consentBy, 1]]);
  const jf = K.judge(fixed, '2027-01', '2027-01-31', REQS);
  t('期限どおりに評価・計画・同意を入れれば次の月は○（judge で確かめる）', jf.plan.st === 'ok' && jf.review.st === 'ok' && jf.consent.st === 'ok', ST(jf));
  const late = KP_OVER.concat([['2027-01-02', '2027-04-02', '2027-01-02', R1.consentBy, 1]]);
  t('評価と計画の見直しが期限の翌日（1/2）だと次の月は×のまま', K.judge(late, '2027-01', '2027-01-31', REQS).review.st === 'ng', ST(K.judge(late, '2027-01', '2027-01-31', REQS)));
  const kpCons = [['2026-11-02', '2027-02-02', '2026-10-30', '', 0]];
  const R2 = K.restoreBy(kpCons, '2026-12', MWF, '2026-12-14', REQS);
  t('説明と同意だけの×は評価の日を出さない', R2 && !R2.ok && R2.evalBy === '' && R2.consentBy === '2027-01-01', R2);
  const kpCons2 = [['2026-11-02', '2027-02-02', '2026-10-30', R2.consentBy, 1]];
  t('同意の日を期限に入れれば次の月は○', ST(K.judge(kpCons2, '2027-01', '2027-01-31', REQS)) === 'ok,ok,ok,na', ST(K.judge(kpCons2, '2027-01', '2027-01-31', REQS)));
  const R3 = K.restoreBy(kpDone, '2026-12', MWF, '2026-12-14', REQS);
  t('今の記録で次の月が○なら期限を出さない（ok）', R3 && R3.ok === true && K.judge(kpDone, '2026-12', '2026-12-14', REQS).review.st === 'ng', R3);
  const KP_N3 = [['2026-09-20', '2026-12-20', '2026-09-18', '', 0]];
  const R4 = K.restoreBy(KP_N3, '2026-11', MWF, '2026-12-14', REQS);
  t('11月を開いた時の12月の期限は、見直しは期限の翌日（12/21・まだ）・同意は過ぎた利用日（12/2）で、全部過ぎたとは出さない', R4 && R4.evalBy === '2026-12-21' && !R4.evalPast && R4.consentBy === '2026-12-02' && R4.consentPast && !R4.past, R4);
  const KP_J = [['2026-10-20', '2027-01-20', '2026-10-18', '', 0]];
  const R5 = K.restoreBy(KP_J, '2026-12', MWF, '2026-12-14', REQS);
  t('期限が次の月の途中にある方の評価の日は、その期限の翌日（1/21）', R5 && R5.evalBy === '2027-01-21' && R5.consentBy === '2027-01-01', R5);
  const okJ = [['2026-10-20', '2027-01-20', '2026-10-18', R5.consentBy, 1], [R5.evalBy, '2027-04-21', R5.evalBy, R5.evalBy, 1]];
  const lateJ = [['2026-10-20', '2027-01-20', '2026-10-18', R5.consentBy, 1], ['2027-01-22', '2027-04-22', '2027-01-22', '2027-01-22', 1]];
  t('その期限どおりなら次の月は○・1日遅れると×（judge で確かめる）', ST(K.judge(okJ, '2027-01', '2027-01-31', REQS)) === 'ok,ok,ok,na' && K.judge(lateJ, '2027-01', '2027-01-31', REQS).review.st === 'ng', [ST(K.judge(okJ, '2027-01', '2027-01-31', REQS)), ST(K.judge(lateJ, '2027-01', '2027-01-31', REQS))]);
  t('過ぎた月の次の月の期限は past', K.restoreBy(kpCons, '2026-10', MWF, '2026-12-14', REQS).past === true, K.restoreBy(kpCons, '2026-10', MWF, '2026-12-14', REQS));
  t('曜日が分からない時は次の月の1日', K.restoreBy(KP_OVER, '2026-12', null, '2026-12-14', REQS).consentBy === '2027-01-01' && K.restoreBy(KP_OVER, '2026-12', null, '2026-12-14', REQS).firstKnown === false, '');
  t('作り直し待ちの方は期限を出さない（null）', K.restoreBy(undefined, '2026-12', MWF, '2026-12-14', REQS) === null, '');
  const MR = [{ masterId: 'R9101', name: '架空 一郎', kp: KP_OVER, dows: MWF, careLevel: '要介護2' }, { masterId: 'R9102', name: '架空 二郎', kp: [], dows: [0], careLevel: '要介護1' },
    { masterId: 'R9103', name: '架空 三郎', kp: [['2026-11-01', '2027-02-01', '2026-10-30', '2026-11-01', 1]], dows: MWF, careLevel: '要介護3' }];
  /* 一郎 3118円・二郎 30×4日（12月の月曜）＝120＋12＝132単位×10.5＝1386円 → 4504円 */
  t('今月このままだと失う額は×の方の合計', K.menuLoss(MR, '2026-12-14', REQS, RATE) === 4504, K.menuLoss(MR, '2026-12-14', REQS, RATE));
  t('×の方の曜日が1人でも分からない・報酬の表が読めない・数えられない日は出さない（null）',
    K.menuLoss(MR.map((r, i) => i === 1 ? Object.assign({}, r, { dows: null }) : r), '2026-12-14', REQS, RATE) === null &&
    K.menuLoss(MR, '2026-12-14', REQS, { ok: false }) === null && K.menuLoss(MR, '2026-12-14', K.reqsOf(null, TODAY), RATE) === null, '');
  t('×の方がいなければ 0', K.menuLoss([MR[2]], '2026-12-14', REQS, RATE) === 0, '');
  t('要支援の方の×は 0円として足す・介護度が分からない方の×があれば出さない', K.menuLoss(MR.concat([{ masterId: 'R9104', name: '架空 四郎', kp: [], dows: MWF, careLevel: '要支援1' }]), '2026-12-14', REQS, RATE) === 4504 &&
    K.menuLoss(MR.concat([{ masterId: 'R9104', name: '架空 四郎', kp: [], dows: MWF, careLevel: '' }]), '2026-12-14', REQS, RATE) === null, '');
  t('今日はまだ○の方の今月の途中の期限切れも足す', K.menuLoss(MR.concat([{ masterId: 'R9105', name: '架空 五郎', kp: KP_MID, dows: MWF, careLevel: '要介護1' }]), '2026-12-14', REQS, RATE) === 4504 + 1732, '');

  const b3 = { v: 1, at: '2026-12-03', overdue: 0, warn: 0, none: 0, kx: 2, ky: 4504 };
  t('管理者・今月の控え・月の1〜7日なら「今月このままだと失う額 約n円」', box.dueText(J(b3), '2026-12-05', 'admin') === '加算の要件×2・今月このままだと失う額 約4,504円（12/3時点）', box.dueText(J(b3), '2026-12-05', 'admin'));
  t('管理者でない時は額を出さない（人数は出す）', box.dueText(J(b3), '2026-12-05', 'office') === '加算の要件×2（12/3時点）' && box.dueText(J(b3), '2026-12-05', '') === '加算の要件×2（12/3時点）', '');
  t('月の8日からは額を出さない', box.dueText(J(b3), '2026-12-08', 'admin') === '加算の要件×2（12/3時点）', box.dueText(J(b3), '2026-12-08', 'admin'));
  t('先月に数えた額を今月と出さない', box.dueText(J(Object.assign({}, b3, { at: '2026-11-30' })), '2026-12-02', 'admin') === '加算の要件×2（11/30時点）', box.dueText(J(Object.assign({}, b3, { at: '2026-11-30' })), '2026-12-02', 'admin'));
  t('0円は出さない', box.dueText(J(Object.assign({}, b3, { ky: 0 })), '2026-12-05', 'admin') === '加算の要件×2（12/3時点）', '');
  t('ky の形が違う・kx の無い ky は全部出さない', box.dueText(J(Object.assign({}, b3, { ky: '4504' })), '2026-12-05', 'admin') === '' &&
    box.dueText(J(Object.assign({}, b3, { ky: 1.5 })), '2026-12-05', 'admin') === '' && box.dueText(J(Object.assign({}, b3, { ky: -1 })), '2026-12-05', 'admin') === '' &&
    box.dueText(J({ v: 1, at: '2026-12-03', overdue: 1, warn: 0, none: 0, ky: 10 }), '2026-12-05', 'admin') === '', '');

  t('画面は報酬の表を週間計画の読み込み（j.data）から rateOf で読み、メモリだけに置く', /KZ_RATE = window\.TPKasan \? TPKasan\.rateOf\(j\.data, kasanBasePrice\(\)\) : null;/.test(TPH) && !/localStorage[^\n]*(KZ_RATE|DAYDOW|ky)/.test(TPH), '');
  t('メニューの控えへ額（ky）を足すのは数えられた時だけ', /if \(typeof ky === 'number'\) sum\.ky = ky;/.test(kz) && /TPKasan\.menuLoss\(rows, today, reqs, KZ_RATE\)/.test(kz), '');
  t('×の方の行の下に見込みと期限を出す（textContent・参考値の注記つき）', /function kasanLossEl\(/.test(kz) && /TPKasan\.restoreBy\(src\.kp, ym, src\.dows, today, reqs\)/.test(kz) && /id="kzLossNote" hidden>[^<]*請求根拠ではありません/.test(TPH), '');

  t('画面は今月を projOf で見込み、介護度を渡して数える', /var P = TPKasan\.projOf\(src\.kp, ym, today, reqs\);\n    var L = TPKasan\.lossOf\(P, ym, src\.dows, KZ_RATE, s_\(src\.careLevel\)\);/.test(kz) && /careLevel: s_\(list\[i\]\.careLevel\)/.test(TPH), '');
  t('「今月中に入れると今月も○に戻ります」は出さない', !/今月も○に戻ります/.test(TPH), '');
  t('週間計画を読む前に曜日と報酬の表を捨てる（読めなかった道で使い回さない）', /function loadDaySet\(\) \{\n  DAYDOW = \{\}; DAYDOWN = \{\}; KZ_RATE = null;/.test(TPH), '');

  console.log('\n— H. 評価と同意の期限・担当の札・CSV・×から○へ戻せた実績 —');
  const KP_SIGNED = [['2026-09-20', '2026-12-20', '2026-09-18', '2026-09-20', 1]];
  const D1 = K.duesOf(KP_SIGNED, '');
  /* 次の計画の分は「評価の日＋13日」と「評価の日の月の末日」の早い方（12/20＋13日＝1/2 は月をまたぐので 12/31・H2 の反証レビューで決まりを直した） */
  t('評価の日は最新の期の期限・同意がそろっていれば次の計画の分（評価の日＋13日か、その月の末日の早い方）', D1 && D1.evalBy === '2026-12-20' && D1.consentBy === '2026-12-31' && D1.consentNow === false, D1);
  const KP_UNSIGNED = [['2026-12-10', '2027-03-10', '2026-12-01', '', 0]];
  const D2 = K.duesOf(KP_UNSIGNED, '');
  t('今の期に説明日か署名が無ければ、作成日から14日目（作成日＋13日）が同意の期限', D2 && D2.consentBy === '2026-12-23' && D2.consentNow === true, D2);
  t('手で上書きした次回期限が早い時はそちら・遅い時は数え方の期限', K.duesOf(KP_SIGNED, '2026-12-15').evalBy === '2026-12-15' && K.duesOf(KP_SIGNED, '2027-01-15').evalBy === '2026-12-20', '');
  t('kp が無い・崩れている・期が無い時は出さない（null）', K.duesOf(undefined) === null && K.duesOf([]) === null && K.duesOf([['x']]) === null, '');
  t('評価の日の当日は見直しが×でなく、翌日から×（judge と同じ物差し）',
    K.judge(KP_SIGNED, '2026-12', D1.evalBy, REQS).review.st === 'ok' && K.judge(KP_SIGNED, '2026-12', '2026-12-21', REQS).review.st === 'ng', '');
  t('同意の期限の当日は記録待ち（△）、翌日から×',
    K.judge(KP_UNSIGNED, '2026-12', D2.consentBy, REQS).consent.st === 'pend' && K.judge(KP_UNSIGNED, '2026-12', '2026-12-24', REQS).consent.st === 'ng', '');
  const stg = ['2026-12-16', '2026-12-15', '2026-12-05', '2026-12-04', '2026-12-01', '2026-11-30'].map((d) => K.stageOf(d, '2026-12-01'));
  t('札の段: 15日前=なし・14〜4日前=14日以内・3〜0日前=3日以内・過ぎた=過ぎています', J(stg) === J(['', 'd14', 'd14', 'd3', 'd3', 'over']), stg);
  t('日付が読めない時は札を出さない', K.stageOf('', '2026-12-01') === '' && K.stageOf('2026-12-01', 'x') === '', '');
  const DR = [{ masterId: 'R9201', name: '架空 一子', kp: KP_SIGNED, nextDue: '', tr: 'S1' },
    { masterId: 'R9202', name: '架空 二子', kp: KP_UNSIGNED, nextDue: '', tr: 'S2' },
    { masterId: 'R9203', name: '架空 三子', kp: [['2026-12-01', '2026-12-20', '2026-11-30', '2026-12-01', 1]], nextDue: '', tr: '' },
    { masterId: 'R9204', name: '架空 四子', kp: undefined, nextDue: '', tr: 'S1' }];
  const DI = K.dueItems(DR, '2026-12-10');
  t('期限の候補は1人に評価と同意の2つ・日付の早い順・kp の無い方は出さない', DI.length === 6 && DI.every((x, i) => i === 0 || DI[i - 1].by <= x.by) && !DI.some((x) => x.masterId === 'R9204'), DI.map((x) => x.by + x.kind));
  const DB = K.dueBadges(DI, 'S1');
  t('担当の札はその担当の分と担当が分からない方の分（ほかの担当の分は出さない）・14日より先は出さない',
    DB.length && DB.every((x) => x.tr === 'S1' || x.tr === '') && DB.some((x) => x.tr === '') && DB.every((x) => x.stage), DB.map((x) => x.masterId + x.kind + x.stage));
  t('担当を選んでいない時は全員の分', K.dueBadges(DI, '').length === DI.filter((x) => x.stage).length, '');
  const CSV = K.csvOf(DI, '2026-12-21');
  t('CSV は Google カレンダーの取り込みの形（見出しの行・月/日/年・終日）', CSV.text.split('\r\n')[0] === 'Subject,Start Date,All Day Event,Description,Private' && /"12\/23\/2026","True"/.test(CSV.text), CSV.text);
  t('CSV に氏名・利用者番号・職員の番号を入れない', !/架空|R92\d\d|"S1"|S2/.test(CSV.text), CSV.text);
  t('同じ日・同じ種類は人数でまとめ、過ぎた候補は入れず数だけ返す', /評価（居宅訪問と計画の見直し）の期限 2名/.test(K.csvOf(DI, '2026-12-10').text) && CSV.past === 2 && CSV.rows === 3, [CSV.rows, CSV.past, K.csvOf(DI, '2026-12-10').text]);

  /* 月の締め（架空の4名・12月に×＝見直しの期限 12/20 を過ぎた方） */
  const KP_BACK = KP_SIGNED.concat([['2026-12-28', '2027-03-28', '2026-12-20', '2026-12-28', 1]]);   /* 12/28 に新しい期を作り、1月は全部○ */
  const CR = [{ masterId: 'R9301', name: '架空 甲', kp: KP_BACK, dows: MWF, careLevel: '要介護2' },
    { masterId: 'R9302', name: '架空 乙', kp: KP_SIGNED, dows: MWF, careLevel: '要介護1' },        /* 12月×・1月も× */
    { masterId: 'R9303', name: '架空 丙', kp: KP_SIGNED, dows: MWF, careLevel: '要支援1' },        /* 数えない */
    { masterId: 'R9304', name: '架空 丁', kp: [['2026-10-01', '2027-01-01', '2026-09-30', '2026-10-01', 1]], dows: MWF, careLevel: '要介護3' }];   /* 12月は○ */
  const C1 = K.closeMonth(CR, '2026-12', '2027-01-05', REQS, RATE);
  const decLoss = ['R9301', 'R9302'].map((id) => K.lossOf(K.judge(CR.find((r) => r.masterId === id).kp, '2026-12', '2027-01-05', REQS), '2026-12', MWF, RATE, '要介護1').yen).reduce((a, b) => a + b, 0);
  t('1段目: 終わった月に×のあった方の番号・人数・算定できなかった見込みの額（要支援は数えない）', C1 && C1.ng === 2 && J(C1.ids) === J(['R9301', 'R9302']) && C1.yen === decLoss && C1.nyen === 0 && C1.at === '2027-01-05', [C1, decLoss]);
  t('1段目: 月が終わっていない・作り直し待ちがいる・要件を確かめていない時は締めない（null）',
    K.closeMonth(CR, '2027-01', '2027-01-05', REQS, RATE) === null &&
    K.closeMonth(CR.concat([{ masterId: 'R9305', name: '架空 戊', kp: undefined, dows: MWF, careLevel: '要介護1' }]), '2026-12', '2027-01-05', REQS, RATE) === null &&
    K.closeMonth(CR, '2026-12', '2027-01-05', K.reqsOf(null, TODAY), RATE) === null, '');
  t('1段目: 報酬の表が読めない時は人数を残し、額は「数えられない」に数える', K.closeMonth(CR, '2026-12', '2027-01-05', REQS, { ok: false }).nyen === 2, '');
  const C1e = Object.assign({}, C1);
  const F1 = K.finishMonth(C1e, CR, '2026-12', '2027-02-03', REQS, RATE);
  const janFull = K.lossOf({ plan: { st: 'ng' } }, '2027-01', MWF, RATE, '要介護2').yen;
  t('2段目: 翌月に3つの要件が全部○に戻った人数と、その方が翌月に算定できた見込みの額', F1 && F1.back === 1 && F1.byen === janFull && F1.bnyen === 0 && F1.gone === 0 && janFull > 0, [F1, janFull]);
  t('2段目: 翌月が終わっていない時は数えない（null）', K.finishMonth(C1e, CR, '2026-12', '2027-01-31', REQS, RATE) === null, '');
  t('2段目: デイ利用者でなくなった方は戻せなかった方として別に数える', K.finishMonth(C1e, CR.filter((r) => r.masterId !== 'R9302'), '2026-12', '2027-02-03', REQS, RATE).gone === 1, '');
  const done = Object.assign({}, C1, F1); delete done.ids;
  t('締めた記録の形を確かめる（番号の数と人数が違う・戻せた方が×の方より多い・額が負は崩れ）',
    K.logEntryOk(C1) && K.logEntryOk(done) && !K.logEntryOk(Object.assign({}, C1, { ng: 3 })) && !K.logEntryOk(Object.assign({}, done, { back: 5 })) &&
    !K.logEntryOk(Object.assign({}, C1, { yen: -1 })) && !K.logEntryOk(Object.assign({}, C1, { ids: ['<x>', 'R1'] })) && !K.logEntryOk('x'), '');
  const LT = K.logTable({ '2026-11': done, '2026-12': C1, '2026-10': { ng: 'x' }, 'bad': done });
  t('月ごとの表は新しい月から・崩れた月は数だけ・2段目の前は戻せた数を出さない',
    LT.rows.map((r) => r.ym).join() === '2026-12,2026-11' && LT.bad === 1 && LT.rows[0].done === false && LT.rows[0].back === null && LT.rows[1].back === 1 && LT.rows[1].byen === janFull, LT);
  const CP0 = K.closePlan({}, '2027-01-05');
  t('締める月: 記録の無い月は先月から3か月前まで（先月より前は遅れて締めた印）', J(CP0) === J([{ ym: '2026-10', op: 'close', late: true }, { ym: '2026-11', op: 'close', late: true }, { ym: '2026-12', op: 'close', late: false }]), CP0);
  const CP1 = K.closePlan({ '2026-10': done, '2026-11': done, '2026-12': C1 }, '2027-02-01');
  t('1段目だけ済んで翌月も終わった月は2段目・済んだ月は何もしない', J(CP1) === J([{ ym: '2026-12', op: 'finish' }, { ym: '2027-01', op: 'close', late: false }]), CP1);
  t('翌月がまだの月は2段目にしない', J(K.closePlan({ '2026-11': done, '2026-10': done, '2026-12': C1 }, '2027-01-20')) === J([]), K.closePlan({ '2026-11': done, '2026-10': done, '2026-12': C1 }, '2027-01-20'));

  /* 画面の作り（静的に確かめる） */
  const dz = TPH.slice(TPH.indexOf('function dueRowsOf('), TPH.indexOf('function cell(label, text)'));
  t('CSV は csvOf だけで組み、氏名・番号を渡す経路を持たない（担当を1人選んだ時だけ）', /TPKasan\.csvOf\(mine, todayYmd\(\)\)/.test(dz) && /if \(!cur \|\| cur === '-' \|\| staffIds\(\)\.indexOf\(cur\) < 0\) return;/.test(dz) && !/\.name[^\n]*Blob|Blob[^\n]*\.name/.test(dz), '');
  t('氏名は textContent で出す（innerHTML を使わない）', !/innerHTML/.test(dz), '');
  t('実績は一覧の情報の設定（settings.kasanLog）にだけ置き、端末には残さない', /idx\.settings\.kasanLog = out;/.test(dz) && !/localStorage[^\n]*kasanLog|lsSet\([^\n]*kasanLog/.test(TPH), '');
  t('書いた月は上書きしない（1段目は無い時だけ・2段目は番号が同じで2段目が無い時だけ）', /if \(p\.op === 'close'\) \{ if \(cur === undefined\) log\[ym\] = p\.v; return; \}/.test(dz) && /cur\.at2 !== undefined \|\| !Array\.isArray\(cur\.ids\) \|\| cur\.ids\.join\(','\) !== p\.ids\) return;/.test(dz) && /if \(k !== 'ids'\)/.test(dz), '');
  t('締めはメニューの期限の件数と同じ守りの後だけで呼ぶ', /localStorage\.setItem\(MENU_DUE_KEY, JSON\.stringify\(sum\)\); \}\n    kasanCloseMonths\(list, today\);/.test(TPH) && /KZ_RATE\.ok !== true\) return;/.test(dz), '');
  t('一覧の情報の読み書きは設定の塊をそのまま持つ（古い版の保存でも実績が消えない）', /settings: isObj\(d\) && isObj\(d\.settings\) \? d\.settings : defSettings\(\),/.test(TPH) && /idx\.settings\.defaults = d;/.test(TPH) && !/idx\.settings = \{/.test(TPH), '');
  t('一覧の情報の行に担当の職員の番号（tr）を入れる・氏名は入れない', /tr: trOfPlan\(latest, st\),/.test(TPH) && /return s_\(st\.staff\[i\]\.id\);/.test(TPH.slice(TPH.indexOf('function trOfPlan('), TPH.indexOf('function trOfPlan(') + 600)), '');
  t('選んだ担当は職員の一覧にある値だけ復元する', /lsGet\(LS\.dueTr, ch, ''\)/.test(dz) && /dueTr: 'tp_dueTr'/.test(TPH), '');
  t('現場の端末では担当の札を出さない', /function renderDueBand\(\) \{\n  var host = \$\('tpDueBand'\);\n  clear\(host\); host\.hidden = true;\n  if \(isFieldDevice\(\)\) return;/.test(dz), '');

  console.log('\n— H2. 反証レビューで見つかった場面（2026-12-16） —');
  const KP_LATE = [['2026-11-25', '2027-02-25', '2026-11-20', '', 0]];
  const DL = K.duesOf(KP_LATE, '');
  t('月末の13日以内に作った期の同意の期限は、作成日の月の末日（月をまたいで前の月を×にしない）', DL.consentBy === '2026-11-30', DL);
  const KP_LATE_OK = [['2026-11-25', '2027-02-25', '2026-11-20', DL.consentBy, 1]];
  t('期限の日に説明日を入れ署名を受け取れば、作った月の同意は×にならない', K.judge(KP_LATE_OK, '2026-11', '2026-12-20', REQS).consent.st === 'ok', K.judge(KP_LATE_OK, '2026-11', '2026-12-20', REQS).consent);
  t('期限の翌日に説明日を入れると、作った月の同意は×（judge と同じ物差し）', K.judge([['2026-11-25', '2027-02-25', '2026-11-20', '2026-12-01', 1]], '2026-11', '2026-12-20', REQS).consent.st === 'ng', '');
  const DNV = K.duesOf([['2026-11-28', '2027-02-28', '', '2026-11-28', 1]], '');
  t('居宅訪問日の無い期は、評価の日を作成日（過ぎています）にする（judge は今の期を始めから×にする）', DNV.evalBy === '2026-11-28' && DNV.noVisit === true && K.stageOf(DNV.evalBy, '2026-12-10') === 'over' &&
    K.judge([['2026-11-28', '2027-02-28', '', '2026-11-28', 1]], '2026-12', '2026-12-10', REQS).review.st === 'ng', DNV);
  t('作り直し待ち（計画があるのに kp が無い）の方は、期限を出せない人数として数える（計画の無い方は数えない）',
    K.dueWait([{ kp: undefined }, { kp: [] }, { kp: KP_SIGNED }, { kp: [['x']] }]) === 2, '');
  const PR = [{ masterId: 'R9401', name: '架空 子', kp: [['2026-11-25', '2027-02-25', '2026-11-20', '', 0]], dows: MWF, careLevel: '要介護1' }];
  t('1段目: 記録待ち（△）の方がいる月は締めず次に回す（×でないと凍結しない）', K.closeMonth(PR, '2026-11', '2026-12-01', REQS, RATE) === null &&
    K.closeMonth(PR, '2026-11', '2026-12-20', REQS, RATE).ng === 1, [K.closeMonth(PR, '2026-11', '2026-12-01', REQS, RATE)]);
  const PEND2 = { ng: 1, yen: 0, nyen: 0, at: '2026-11-02', ids: ['R9402'] };
  const PR2 = [{ masterId: 'R9402', name: '架空 孫', kp: [['2026-08-24', '2026-11-24', '2026-08-20', '2026-08-24', 1], ['2026-11-24', '2027-02-24', '2026-11-20', '', 0]], dows: MWF, careLevel: '要介護1' }];
  t('2段目: 翌月に記録待ち（△）の方がいる時は数えず次に回す（戻せなかったと凍結しない）', K.finishMonth(PEND2, PR2, '2026-10', '2026-12-01', REQS, RATE) === null, K.finishMonth(PEND2, PR2, '2026-10', '2026-12-01', REQS, RATE));
  const PR2b = [Object.assign({}, PR2[0], { kp: [PR2[0].kp[0], ['2026-11-24', '2027-02-24', '2026-11-20', '2026-11-24', 1]] })];
  t('2段目: 後から署名が入り翌月が全部○なら戻せたに入る', K.finishMonth(PEND2, PR2b, '2026-10', '2026-12-10', REQS, RATE).back === 1, K.finishMonth(PEND2, PR2b, '2026-10', '2026-12-10', REQS, RATE));
  const CPW = K.closePlan({ '2026-10': PEND2 }, '2027-02-01');
  t('2段目は3か月の窓を過ぎても出す（番号を残したままにしない）', CPW.some((o) => o.ym === '2026-10' && o.op === 'finish'), CPW);
  const NP = [{ masterId: 'R9403', name: '架空 曾', kp: [], dows: MWF, careLevel: '要介護1', adm: '2026-09-01' },
    { masterId: 'R9404', name: '架空 玄', kp: [['2026-12-01', '2027-03-01', '2026-11-28', '2026-12-01', 1]], dows: MWF, careLevel: '要介護2', adm: '2026-11-16' },
    { masterId: 'R9405', name: '架空 来', kp: [], dows: MWF, careLevel: '要介護1', adm: '2026-12-03' },
    { masterId: 'R9406', name: '架空 昆', kp: [], dows: MWF, careLevel: '要介護1', adm: '' }];
  const CNP = K.closeMonth(NP, '2026-11', '2026-12-20', REQS, RATE);
  t('1段目: その月に計画が無かった方は、入居日がその月の末日以前の時だけ×に数える（入居日の分からない方・翌月に入居した方は数えない）', CNP && J(CNP.ids) === J(['R9403', 'R9404']), CNP);
  const fullNov = K.lossOf({ plan: { st: 'ng' } }, '2026-11', MWF, RATE, '要介護1').yen;
  const halfNov = K.lossOf({ plan: { st: 'ng', ranges: [['2026-11-16', '2026-11-30']] } }, '2026-11', MWF, RATE, '要介護1').yen;
  t('月の途中で入居した方の額は入居日から数える', CNP.yen === fullNov + halfNov && halfNov < fullNov, [CNP.yen, fullNov, halfNov]);
  t('2段目: 翌月に要支援になった方は戻せたに入れ、額は数えられないに入れる', (() => { const f = K.finishMonth({ ng: 1, yen: 0, nyen: 0, at: '2026-12-01', ids: ['R9301'] }, [Object.assign({}, CR[0], { careLevel: '要支援1' })], '2026-12', '2027-02-03', REQS, RATE); return f.back === 1 && f.byen === 0 && f.bnyen === 1; })(), '');
  t('担当（tr）の鍵の無い行も起動時の自己修復で入れ直す', /\(!TPKasan\.kpOk\(r\.kp\) \|\| typeof r\.tr !== 'string'\)/.test(TPH), '');
  t('締めを書けなかった月が残る時は締め終えた印を付けず、保存に失敗した日はこの読み込みで送り直さない', /if \(ks\.length === ops\.length\) KZ_CLOSED_YMD = today;/.test(TPH) && /KZ_CLOSE_FAIL = today;/.test(TPH) && /KZ_CLOSE_FAIL === today/.test(TPH) && !/\n\s+KZ_CLOSED_YMD = '';/.test(TPH), '');

  console.log('\n' + (fail ? '✗ ' + fail + ' 件失敗 / ' : '✓ ') + pass + ' 件合格');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('✗ 例外: ' + (e && e.message)); process.exit(1); });
