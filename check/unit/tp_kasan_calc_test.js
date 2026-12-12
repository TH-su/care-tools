/* tp_kasan_calc_test.js — 個別機能訓練計画書の「加算の要件」（月ごとの○×）の試験（2026-12-12 本人指示）
   実行: node check/unit/tp_kasan_calc_test.js
   守ること:
     A 要件の中身と出典は施設情報の trainingKasan から読む。出典・URL（https://）・確かめた日のどれかが無い・崩れている要件は「未確認」
     B 判定は期ごとの日付だけの要約（kp）で行い、×・記録待ち・未確認・確かめられない・作り直し待ち・先の月を分ける
     C メニューの札に数えるのは×だけ。数えられない時（作り直し待ちがいる・要件を1つも確かめていない）は鍵を書かない
     D メニューの札の文字「加算の要件×n」（鍵の無い前の控えは今までどおり・形が違えば出さない）
     E 画面は要件・氏名を textContent で出し、端末に残すのは見ていた月だけ。メニューの控えには人数だけ
     F 施設情報を貼る前の確かめ（facility-secret-check）も同じ読み方で崩れを止める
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

  console.log('\n' + (fail ? '✗ ' + fail + ' 件失敗 / ' : '✓ ') + pass + ' 件合格');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('✗ 例外: ' + (e && e.message)); process.exit(1); });
