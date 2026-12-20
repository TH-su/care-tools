/* 入居者マスタの「証の期限」の決まり（res-ins-calc.js・本人依頼 2026-12-20）の試験
   実行: node check/unit/res_ins_calc_test.js
   守ること: 日付は YYYY-MM-DD だけを読む（存在しない日は読まない）・日数は満了日−今日（当日は期限内）・区分の境目は -1／0／30／31／60／61 日。
     負担割合証の期は 8/1〜翌7/31・確かめの一覧は 6/1 から次の期。数え方は共通 DB の res_ins_count と同じ。
     氏名を受け取るのは noticeLine だけで、ほかの関数の答えに氏名は入らない。
   ★データはすべて架空（架空の番号・架空の氏名）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'res-ins-calc.js'), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 500) : '')); } }

const C = require(path.join(ROOT, 'res-ins-calc.js'));
const row = (id, rid, kind, o) => Object.assign({ id, rid, kind, validTo: null, checkedOn: null, rate: null, sub: null, na: false, rev: 1 }, o || {});

say('■ 日付と日数');
t('YYYY-MM-DD だけを読む', !!C.ymd('2026-12-20') && C.ymd('2026/12/20') === null && C.ymd('2026-1-2') === null && C.ymd('') === null && C.ymd(null) === null && C.ymd(20261220) === null);
t('存在しない日は読まない（2月30日・4月31日・13月）', C.ymd('2026-02-30') === null && C.ymd('2026-04-31') === null && C.ymd('2026-13-01') === null && C.ymd('2026-00-10') === null);
t('うるう年: 2028-02-29 は読み、2027-02-29 は読まない', !!C.ymd('2028-02-29') && C.ymd('2027-02-29') === null && C.ymd('2100-02-29') === null && !!C.ymd('2000-02-29'));
t('うるう年をまたぐ日数（2028-02-28 → 2028-03-01 は2日）', C.days('2028-03-01', '2028-02-28') === 2 && C.days('2027-03-01', '2027-02-28') === 1);
t('満了日の当日は 0 日（期限内）', C.days('2026-12-20', '2026-12-20') === 0);
t('どちらかが読めなければ null', C.days('2026-02-30', '2026-12-20') === null && C.days('2026-12-20', 'x') === null);
t('入居者マスタの certExpiryClass と同じ数え方（UTC の日の差）', C.days('2027-01-01', '2026-12-31') === 1 && C.days('2026-03-29', '2026-03-28') === 1);
{
  const B = (n) => C.bucket(C.days(C.addDays('2026-12-20', n), '2026-12-20'));
  t('境目: -1日＝切れ・0日＝30日・30日＝30日・31日＝60日・60日＝60日・61日＝それより先',
    B(-1) === 'over' && B(0) === 'd30' && B(30) === 'd30' && B(31) === 'd60' && B(60) === 'd60' && B(61) === 'later', [-1, 0, 30, 31, 60, 61].map(B));
  t('日数が無い時は none', C.bucket(null) === 'none' && C.bucket(NaN) === 'none');
}
t('あと何日の文', C.daysText(-3) === '3日超過' && C.daysText(0) === '今日まで' && C.daysText(5) === 'あと5日' && C.daysText(null) === '');

say('■ 負担割合証の期');
t('7/31 は今年の 7/31 の期・8/1 は翌年の 7/31 の期', C.termEnd('2026-07-31') === '2026-07-31' && C.termEnd('2026-08-01') === '2027-07-31');
t('1月は今年の 7/31 の期', C.termEnd('2027-01-15') === '2027-07-31');
t('確かめの一覧の期: 5/31 は今の期・6/1 から次の期', C.listTermEnd('2027-05-31') === '2027-07-31' && C.listTermEnd('2027-06-01') === '2028-07-31' && C.listTermEnd('2027-07-31') === '2028-07-31' && C.listTermEnd('2027-08-01') === '2028-07-31');
t('期の始まり・前の期', C.termStart('2027-07-31') === '2026-08-01' && C.prevTermEnd('2027-07-31') === '2026-07-31');
t('うるう年の 6/1 の前後でも 61 日で数える（2028-05-31 は今の期・2028-06-01 は次の期）', C.listTermEnd('2028-05-31') === '2028-07-31' && C.listTermEnd('2028-06-01') === '2029-07-31');

say('■ 1人ごとの証と数（共通 DB の res_ins_count と同じ）');
const TODAY = '2026-12-20';
{
  const people = [
    { rid: 'R001', certEnd: '2026-12-19', copay: '1' },            // 認定 切れ（-1）
    { rid: 'R002', certEnd: '2026-12-20', copay: '2' },            // 認定 30日（0）
    { rid: 'R003', certEnd: '2027-01-19', copay: '1' },            // 30日（30）
    { rid: 'R004', certEnd: '2027-01-20', copay: '' },             // 60日（31）
    { rid: 'R005', certEnd: '2027-02-18', copay: '1' },            // 60日（60）
    { rid: 'R006', certEnd: '2027-02-19T00:00:00', copay: '1' },   // 頭10字・61日＝数えない
    { rid: 'R007', certEnd: '令和8年', copay: '1' },               // 日付でない
    { rid: 'R008', certEnd: '', copay: '3' }
  ];
  const rows = [
    row(1, 'R001', 'futan', { validTo: '2027-07-31', rate: 1, checkedOn: '2026-08-02' }),
    row(2, 'R001', 'futan', { validTo: '2026-07-31', rate: 1, checkedOn: '2025-08-02' }),
    row(3, 'R002', 'futan', { validTo: '2026-07-31', rate: 2 }),                      // いちばん先が切れ（-142日）
    row(4, 'R003', 'futan', { validTo: '2027-07-31', na: true }),                     // いちばん先が対象外
    row(5, 'R003', 'futan', { validTo: '2026-07-31', rate: 1 }),                      // 古い行は数えない
    row(6, 'R004', 'iryo', { validTo: '2027-01-10', sub: 'shikaku' }),                // 30日（21）
    row(7, 'R005', 'iryo', { validTo: '2026-12-01', na: true }),                      // 対象外＝数えない
    row(8, 'R006', 'iryo', { validTo: null, sub: 'myna' }),                           // 期限なし＝数えない
    row(9, 'R008', 'kaigo', { checkedOn: '2026-12-01', na: true }),                   // kaigo の na は認定を外さない
    row(10, 'R009', 'futan', { validTo: '2026-07-31', rate: 1 })                       // 在籍でない方の行は数えない
  ];
  const c = C.counts(people, rows, TODAY);
  t('数: 切れ2（認定1・負担1）・30日3（認定2・医療1）・60日2', c.over === 2 && c.d30 === 3 && c.d60 === 2, c);
  const it = C.items(people, rows, TODAY);
  t('負担割合証はいちばん先の行で数える（対象外なら古い行があっても数えない）', it[2].futan.na === true && it[2].futan.end === '' && it[1].futan.bucket === 'over');
  t('負担割合証の行が無い方は未登録', it[3].futan.none === true && it[3].futan.bucket === 'none');
  t('認定の期限は頭10字の日付だけ', it[5].cert.end === '2027-02-19' && it[5].cert.bucket === 'later' && it[6].cert.end === '' && it[6].cert.bucket === 'none');
  t('行なし・空の答えでも止まらない', JSON.stringify(C.counts([], [], TODAY)) === '{"over":0,"d30":0,"d60":0}' && JSON.stringify(C.counts(null, null, TODAY)) === '{"over":0,"d30":0,"d60":0}');
  /* 負担割合証の行の下限（統合 0238 と同じ・今日の年−3 年の7月31日より後だけ数える）の境目 */
  const ppl = [{ rid: 'R111', certEnd: '', copay: '1' }, { rid: 'R112', certEnd: '', copay: '1' }];
  const old = [row(1, 'R111', 'futan', { validTo: '2023-07-31', rate: 1 }), row(2, 'R112', 'futan', { validTo: '2024-07-31', rate: 1 })];
  const it2 = C.items(ppl, old, TODAY);
  t('下限: ' + C.futanFloor(TODAY) + ' ちょうどの行は数えず未登録・その次の期（2024-07-31）は期限切れに数える',
    C.futanFloor(TODAY) === '2023-07-31' && it2[0].futan.none === true && it2[0].futan.bucket === 'none' && it2[1].futan.bucket === 'over' &&
    JSON.stringify(C.counts(ppl, old, TODAY)) === '{"over":1,"d30":0,"d60":0}', it2.map((x) => x.futan));
  t('答えに ver:1 が付いても・rows の欠けた値が null でも読める', C.normRows([row(3, 'R111', 'iryo', { validTo: null, checkedOn: null, rate: null, sub: null, ver: 1 })]).length === 1 && C.normPeople([{ rid: 'R111', certEnd: '', copay: '' }])[0].copay === '');
  const bad = C.normRows([row(20, 'R001', 'futan', { validTo: '2027-06-30', rate: 1 }), row(21, 'R001', 'other'), { id: 'x', rid: 'R001', kind: 'iryo', rev: 1 },
    row(22, 'R001', 'iryo', { validTo: '2027-02-30' }), row(23, 'R001', 'iryo', { validTo: '2027-03-01', sub: '<b>' })]);
  t('形の違う行は捨てる（負担割合証で 7/31 でない・知らない種類・番号が数でない・存在しない日）・知らない sub は空', bad.length === 1 && bad[0].id === 23 && bad[0].sub === '', bad);
  const L = C.lines(it);
  const order = L.map((x) => x.bucket);
  /* 2026-12-20 検品: 医療の「期限なし」（nolimit）を それより先 と 未登録 の間に足した（仕様の変更） */
  const rank = { over: 0, d30: 1, d60: 2, later: 3, nolimit: 4, none: 5, na: 6 };
  t('期限の近い順: 切れ→30日→60日→それより先→期限なし→未登録→対象外', order.every((b, i) => i === 0 || rank[order[i - 1]] <= rank[b]) && order[0] === 'over' && order[order.length - 1] === 'na', order);
  t('同じ区分は日数の短い順（切れは超過の長い方が先）', L[0].rid === 'R002' && L[0].kind === 'futan' && L[1].rid === 'R001' && L[1].kind === 'cert', L.slice(0, 2));
}

say('■ 入居者マスタとの食い違い（今の期の割合と負担割合）');
{
  const people = [{ rid: 'R101', certEnd: '', copay: '1' }, { rid: 'R102', certEnd: '', copay: '2' }, { rid: 'R103', certEnd: '', copay: '' }];
  const rows = [row(1, 'R101', 'futan', { validTo: '2027-07-31', rate: 2, checkedOn: '2026-07-20' }),
    row(2, 'R102', 'futan', { validTo: '2027-07-31', rate: 2 }), row(3, 'R103', 'futan', { validTo: '2027-07-31', rate: 1 })];
  const it = C.items(people, rows, '2026-08-01');
  t('8/1 を過ぎて今の期の割合（2割）がマスタ（1割）と違う方だけ mismatch', it[0].futan.mismatch === true && it[1].futan.mismatch === false && it[2].futan.mismatch === false);
  const it2 = C.items(people, rows, '2026-07-31');
  t('7/31 はまだ前の期なので、次の期の行では食い違いにしない', it2[0].futan.mismatch === false);
}

say('■ 7月の確かめの一覧と請求の担当へ知らせる1行');
{
  const people = [{ rid: 'R201', certEnd: '', copay: '1' }, { rid: 'R202', certEnd: '', copay: '2' }, { rid: 'R203', certEnd: '', copay: '1' }, { rid: 'R204', certEnd: '', copay: '' }];
  const rows = [
    row(1, 'R201', 'futan', { validTo: '2028-07-31', rate: 2, checkedOn: '2027-07-05' }),   // 前の期（2027-07-31）の行が無い → マスタの1割と比べる
    row(2, 'R202', 'futan', { validTo: '2027-07-31', rate: 2 }),
    row(3, 'R202', 'futan', { validTo: '2028-07-31', rate: 1, checkedOn: '2027-07-06' }),
    row(4, 'R203', 'futan', { validTo: '2028-07-31', rate: 1, checkedOn: '2027-07-07' }),
    row(5, 'R204', 'futan', { validTo: '2028-07-31', na: true, checkedOn: '2027-07-07' })
  ];
  const today = '2027-07-10';
  const L = C.julyList(people, rows, today);
  t('一覧は在籍の全員分', L.length === 4 && L.map((x) => x.rid).join() === 'R201,R202,R203,R204');
  t('前の期の行が無ければマスタの割合・あれば行の割合', L[0].prev === 1 && L[0].prevFrom === 'master' && L[1].prev === 2 && L[1].prevFrom === 'row');
  t('変わった方: 1割→2割・2割→1割（同じ割合・前の割合の無い方の対象外は変わっていない）', L[0].changed && L[1].changed && !L[2].changed && !L[3].changed);
  t('確かめ済み: 確かめた日と割合（か対象外）がある', L.every((x) => x.done));
  const names = { R201: '架空 一郎', R202: '見本 花子', R203: '試験 二郎' };
  const line = C.noticeLine(L, (rid) => names[rid], C.termStart(C.listTermEnd(today)));
  t('1行（変わった方あり）', line === '負担割合証の切り替え（令和9年8月1日から）：割合が変わった方 2名（架空 一郎 様 1割→2割、見本 花子 様 2割→1割）。8月分の請求の前に、入居者マスタの負担割合を直してください。', line);
  const L2 = C.julyList(people, rows.filter((r) => r.id !== 1 && r.id !== 3), today);
  const line2 = C.noticeLine(L2, (rid) => names[rid], '2026-08-01');
  t('1行（変わった方なし・確かめていない方が残る）', line2 === '負担割合証の切り替え（令和8年8月1日から）：割合が変わった方はいません（確かめ済み 2名／全 4名）。まだ確かめていない方が 2名 います。', line2);
  const L3 = C.julyList(people.slice(2), rows, today);
  const line3 = C.noticeLine(L3, () => '', '2027-08-01');
  t('1行（変わった方なし・全員確かめ済み）', line3 === '負担割合証の切り替え（令和9年8月1日から）：割合が変わった方はいません（確かめ済み 2名／全 2名）。', line3);
  t('氏名を引けない方は「（氏名を読めない方）」', /（氏名を読めない方） 様 1割→2割/.test(C.noticeLine(L, () => { throw new Error('x'); }, '2027-08-01')));
  const L4 = C.julyList(people, rows, '2027-05-31');
  t('5/31 は今の期（2027-07-31）を見る（前の期 2026-07-31 の行が無いのでマスタの割合と比べる）', L4[1].row && L4[1].row.validTo === '2027-07-31' && L4[1].prev === 2 && L4[1].prevFrom === 'master' && L4[1].now === 2 && !L4[1].changed, L4[1]);
  const sm = C.julySummary(L2);
  t('確かめ済みの数と全員の数', sm.done === 2 && sm.all === 4 && sm.changed === 0);
  t('令和元年と令和の前', C.wareki('2019-08-01') === '令和元年8月1日' && C.wareki('2019-04-30') === '2019年4月30日');
}

say('■ メニューの札の文');
t('「証 切れ2・30日1・60日3」', C.badgeText({ ok: true, over: 2, d30: 1, d60: 3 }) === '証 切れ2・30日1・60日3');
t('答えに ver:1 が付いても同じ', C.badgeText({ ok: true, ver: 1, over: 2, d30: 0, d60: 1 }) === '証 切れ2・60日1');
t('0 の区分は省く', C.badgeText({ ok: true, over: 0, d30: 1, d60: 0 }) === '証 30日1');
t('全部 0 は出さない', C.badgeText({ ok: true, over: 0, d30: 0, d60: 0 }) === '');
t('形の崩れた答えは出さない', [null, {}, { ok: false, error: 'denied' }, { ok: true, over: '1', d30: 0, d60: 0 }, { ok: true, over: -1, d30: 0, d60: 0 }, { ok: true, over: 1.5, d30: 0, d60: 0 }, { ok: true, over: 1 }]
  .every((d) => C.badgeText(d) === ''));

say('■ 期限なし・認定の対象外・証の名前（検品 2026-12-20）');
{
  const ppl = [{ rid: 'R401', certEnd: '', copay: '1' }, { rid: 'R402', certEnd: '', copay: '1' }, { rid: 'R403', certEnd: '2027-06-30', copay: '1' }];
  const rs = [row(1, 'R401', 'iryo', { validTo: null, sub: 'myna' }), row(2, 'R402', 'kaigo', { na: true }), row(3, 'R403', 'iryo', { validTo: '2027-05-01' }),
    row(4, 'R403', 'kaigo', { na: true })];
  const it3 = C.items(ppl, rs, TODAY), L3 = C.lines(it3);
  const by = (rid, k) => L3.filter((x) => x.rid === rid && x.kind === k)[0];
  t('医療の行があり対象外でなく期限が空の方は「期限なし」（未登録ではない）', it3[0].iryo.bucket === 'nolimit' && by('R401', 'iryo').bucket === 'nolimit' && C.BUCKET_LABEL.nolimit === '期限なし');
  t('期限なしは数えない', JSON.stringify(C.counts([ppl[0]], [rs[0]], TODAY)) === '{"over":0,"d30":0,"d60":0}');
  const o = L3.map((x) => x.bucket), iL = o.indexOf('later'), iN = o.indexOf('nolimit'), iU = o.indexOf('none');
  t('並びは それより先 → 期限なし → 未登録', iL >= 0 && iN > iL && iU > iN, o);
  t('介護保険の被保険者証を対象外にした方で認定期間が無い時は、認定の行を「対象外」と出す', by('R402', 'cert').bucket === 'na');
  t('認定期間がある方は対象外にしても期限で出す・数え方は変えない', by('R403', 'cert').bucket === 'later' && JSON.stringify(C.counts([ppl[1]], [rs[1]], TODAY)) === '{"over":0,"d30":0,"d60":0}');
  t('証の名前は1か所（CARD_LABEL は KIND_LABEL の3つと同じ）', JSON.stringify(C.CARD_LABEL) === JSON.stringify({ kaigo: C.KIND_LABEL.kaigo, futan: C.KIND_LABEL.futan, iryo: C.KIND_LABEL.iryo }));
  /* changed は prev が無ければ false・done は確かめた日と（割合か対象外）がそろった時だけ */
  const jp = [{ rid: 'R501', certEnd: '', copay: '' }, { rid: 'R502', certEnd: '', copay: '1' }, { rid: 'R503', certEnd: '', copay: '1' }, { rid: 'R504', certEnd: '', copay: '1' }];
  const jr = [row(11, 'R501', 'futan', { validTo: '2027-07-31', rate: 2, checkedOn: '2026-12-01' }),
    row(12, 'R502', 'futan', { validTo: '2027-07-31', rate: 2, checkedOn: null }),
    row(13, 'R503', 'futan', { validTo: '2027-07-31', rate: null, checkedOn: '2026-12-01' }),
    row(14, 'R504', 'futan', { validTo: '2027-07-31', na: true, checkedOn: '2026-12-01' })];
  const J = C.julyList(jp, jr, TODAY), jb = (rid) => J.filter((x) => x.rid === rid)[0];
  t('changed: 前の割合が無ければ false', jb('R501').prev === null && jb('R501').changed === false && jb('R501').done === true);
  t('done: 確かめた日が無ければ false（割合が変わっていても）', jb('R502').done === false && jb('R502').changed === true);
  t('done: 割合も対象外も無ければ false・対象外なら true', jb('R503').done === false && jb('R504').done === true && jb('R504').na === true);
}

say('■ 氏名を入れない');
{
  const people = [{ rid: 'R301', certEnd: '2026-12-25', copay: '1', name: '架空 一郎', kana: 'かくう' }];
  const rows = [row(1, 'R301', 'futan', { validTo: '2027-07-31', rate: 2, name: '架空 一郎' }), row(2, 'R301', 'iryo', { validTo: '2027-01-01', note: '架空 一郎' })];
  const outs = [C.items(people, rows, TODAY), C.lines(C.items(people, rows, TODAY)), C.counts(people, rows, TODAY), C.julyList(people, rows, '2027-07-01'), C.normPeople(people), C.normRows(rows)];
  t('items・lines・counts・julyList・形の確かめの答えに氏名が出ない', outs.every((o) => !/架空|かくう/.test(JSON.stringify(o))));
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  t('時計を読まない（new Date() を引数なしで使わない・Date.now を使わない）・console・端末を使わない', !/new Date\(\)/.test(code) && !/Date\.now/.test(code) && !/console\.|localStorage|sessionStorage/.test(code) && !/new Date\('/.test(code));
  const ctx = { window: {} }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  t('画面では window.ResInsCalc で読める', !!ctx.ResInsCalc && typeof ctx.ResInsCalc.counts === 'function');
}

say('■ 2回目の検品の直し（2026-12-20）');
{   /* M1: 6/1〜7/31 は、入居者マスタを次の期の割合へ先に直した方を食い違いにしない */
  const P = (copay) => [{ rid: 'R701', certEnd: '', copay }];
  const R = (next) => [row(1, 'R701', 'futan', { validTo: '2027-07-31', rate: 1 })].concat(next ? [row(2, 'R701', 'futan', Object.assign({ validTo: '2028-07-31' }, next))] : []);
  const mm = (copay, next, today) => C.items(P(copay), R(next), today || '2027-07-20')[0].futan.mismatch;
  t('M1 7/20・今の期1割・次の期2割・マスタ2割 → ⚠ なし（マスタを次の期へ先に直した）', mm('2', { rate: 2 }) === false);
  t('M1 7/20・今の期1割・次の期2割・マスタ1割 → 今までどおり（今の期と同じなので ⚠ なし）', mm('1', { rate: 2 }) === false);
  t('M1 7/20・今の期1割・次の期2割・マスタ3割 → ⚠ あり（どちらの期とも違う）', mm('3', { rate: 2 }) === true);
  t('M1 7/20・次の期の行が無い・マスタ2割 → 今までどおり今の期と比べて ⚠ あり', mm('2', null) === true);
  t('M1 7/20・次の期が対象外・マスタ2割 → 今までどおり今の期と比べて ⚠ あり（対象外の行に割合が残っていても）', mm('2', { na: true }) === true && mm('2', { na: true, rate: 2 }) === true);
  t('M1 境目: 5/31 は次の期を見ていないので、次の期2割・マスタ2割でも今の期と比べて ⚠ あり', mm('2', { rate: 2 }, '2027-05-31') === true);
  t('M1 境目: 6/1 から次の期の割合と同じなら ⚠ なし', mm('2', { rate: 2 }, '2027-06-01') === false);
  t('M1 境目: 7/31 まで次の期の割合と同じなら ⚠ なし', mm('2', { rate: 2 }, '2027-07-31') === false);
  const it8 = C.items(P('1'), [row(1, 'R701', 'futan', { validTo: '2028-07-31', rate: 2 })], '2027-08-01')[0];
  t('M1 境目: 8/1 は次の期が今の期になるので、今の期2割・マスタ1割は ⚠ あり', it8.futan.mismatch === true);
  const L = C.lines(C.items(P('2'), R({ rate: 2 }), '2027-07-20')).filter((x) => x.kind === 'futan')[0];
  t('M1 一覧の行（lines）にも同じ判定が渡る', L && L.mismatch === false);
}
{   /* L1: 日付の読み方は共通 DB（統合 0200 の private.cs_lv_date＝頭10字の YYYY-MM-DD を date に直せる日）と同じ */
  t('L1 1900年より前・2200年より後の日も読む（共通 DB は読む）', !!C.ymd('1899-12-31') && !!C.ymd('0001-01-01') && !!C.ymd('2201-01-01') && !!C.ymd('9999-12-31'));
  t('L1 0000年は読まない（共通 DB は date に直せず null）', C.ymd('0000-01-01') === null);
  t('L1 100年より前のうるう年も共通 DB と同じ（0004-02-29 は読む・0050-02-29 は読まない）', !!C.ymd('0004-02-29') && C.ymd('0050-02-29') === null && !!C.ymd('1600-02-29') && C.ymd('1700-02-29') === null);
  t('L1 境目の日数: 1899-12-31 は 1900-01-01 の1日前・0050-03-01 は 0050-02-28 の1日後', C.days('1899-12-31', '1900-01-01') === -1 && C.days('0050-03-01', '0050-02-28') === 1 && C.days('0100-01-01', '0099-12-31') === 1);
  t('L1 年が4桁に満たない日も4桁で書く', C.iso({ y: 50, m: 3, d: 1 }) === '0050-03-01' && C.addDays('0050-02-28', 1) === '0050-03-01');
  const p = [{ rid: 'R801', certEnd: '1899-12-31', copay: '' }, { rid: 'R802', certEnd: '0000-01-01', copay: '' }];
  const np = C.normPeople(p);
  t('L1 認定の終わり 1899-12-31 は読み（期限切れに数える）、0000-01-01 は読まない', np[0].certEnd === '1899-12-31' && np[1].certEnd === '' && C.counts(p, [], '2026-12-20').over === 1);
  const nr = C.normRows([row(1, 'R801', 'kaigo', { checkedOn: '1899-01-01' })]);
  t('L1 共通 DB が受けた古い確かめた日の行を捨てない', nr.length === 1 && nr[0].checkedOn === '1899-01-01');
}

say('■ 3回目の検品の直し（2026-12-20）');
{   /* N1: 画面で打つ日付は 1900〜2200年だけ通す（読む側は今の広い読み方のまま） */
  t('N1 年を2桁で打った「0026-12-20」は画面の入力として通さない', C.isInputYmd('0026-12-20') === false);
  t('N1 境目: 1900-01-01 と 2200-12-31 は通す・1899-12-31 と 2201-01-01 は通さない', C.isInputYmd('1900-01-01') === true && C.isInputYmd('2200-12-31') === true && C.isInputYmd('1899-12-31') === false && C.isInputYmd('2201-01-01') === false);
  t('N1 形の違う値・存在しない日は通さない', C.isInputYmd('') === false && C.isInputYmd(null) === false && C.isInputYmd('2026-02-30') === false && C.isInputYmd('2026/12/20') === false);
  t('N1 読む側は 0026 年も今までどおり読める（ymd・isYmd・normRows・normPeople）', C.isYmd('0026-12-20') && !!C.ymd('0026-12-20') &&
    C.normRows([row(1, 'R901', 'kaigo', { checkedOn: '0026-12-20' })]).length === 1 && C.normPeople([{ rid: 'R901', certEnd: '0026-12-20', copay: '' }])[0].certEnd === '0026-12-20');
}
{   /* N4: 6/1〜7/31 にマスタを次の期の割合へ先に直した方は、⚠ の代わりに知らせの印（early）と今の期の割合を渡す */
  const P = (copay) => [{ rid: 'R701', certEnd: '', copay }];
  const R = (cur, next) => (cur ? [row(1, 'R701', 'futan', Object.assign({ validTo: '2027-07-31' }, cur))] : []).concat(next ? [row(2, 'R701', 'futan', Object.assign({ validTo: '2028-07-31' }, next))] : []);
  const fu = (copay, cur, next, today) => C.items(P(copay), R(cur, next), today || '2027-07-20')[0].futan;
  let f = fu('2', { rate: 1 }, { rate: 2 });
  t('N4 7/20・今の期1割・次の期2割・マスタ2割 → early と今の期の割合1・⚠ なし', f.early === true && f.curRate === 1 && f.mismatch === false, f);
  f = fu('1', { rate: 1 }, { rate: 2 });
  t('N4 マスタが今の期と同じ（1割）なら early も ⚠ も出さない', f.early === false && f.mismatch === false && f.curRate === null);
  f = fu('3', { rate: 1 }, { rate: 2 });
  t('N4 どちらの期とも違う（3割）なら ⚠ で、early は出さない', f.early === false && f.mismatch === true);
  f = fu('2', null, { rate: 2 });
  t('N4 今の期の行が無い時は出さない', f.early === false && f.mismatch === false && f.curRate === null);
  f = fu('2', { na: true }, { rate: 2 });
  t('N4 今の期が対象外の時は出さない', f.early === false && f.mismatch === false);
  f = fu('2', { rate: 1 }, { rate: 2 }, '2027-05-31');
  t('N4 境目: 5/31 は early を出さず今までどおり ⚠', f.early === false && f.mismatch === true);
  f = fu('2', { rate: 1 }, { rate: 2 }, '2027-06-01');
  t('N4 境目: 6/1 から early', f.early === true && f.curRate === 1);
  const L = C.lines(C.items(P('2'), R({ rate: 1 }, { rate: 2 }), '2027-07-20')).filter((x) => x.kind === 'futan')[0];
  t('N4 一覧の行（lines）にも early と今の期の割合が渡る', L && L.early === true && L.curRate === 1 && L.mismatch === false, L);
}

say('■ 対象外と割合ありの間の変化（本人指示 2026-12-20）');
{
  const today = '2027-07-10';   // 一覧の期 2028-07-31・前の期 2027-07-31
  const people = [
    { rid: 'R601', certEnd: '', copay: '1' },   // (a) 1割→2割（前の期の行が無いのでマスタ）
    { rid: 'R602', certEnd: '', copay: '3' },   // (b) 前の期の行 2割 → 対象外
    { rid: 'R603', certEnd: '', copay: '2' },   // (b) 前の期の行が無くマスタ2割 → 対象外
    { rid: 'R604', certEnd: '', copay: '' },    // (c) 前の期 対象外 → 1割
    { rid: 'R605', certEnd: '', copay: '' },    // 前の情報が無い → 対象外（載せない）
    { rid: 'R606', certEnd: '', copay: '2' },   // 対象外 → 対象外（載せない）
    { rid: 'R607', certEnd: '', copay: '2' }    // 一覧の期の行がまだ無い（載せない）
  ];
  const rows = [
    row(1, 'R601', 'futan', { validTo: '2028-07-31', rate: 2, checkedOn: '2027-07-05' }),
    row(2, 'R602', 'futan', { validTo: '2027-07-31', rate: 2 }), row(3, 'R602', 'futan', { validTo: '2028-07-31', na: true, checkedOn: '2027-07-05' }),
    row(4, 'R603', 'futan', { validTo: '2028-07-31', na: true, checkedOn: '2027-07-05' }),
    row(5, 'R604', 'futan', { validTo: '2027-07-31', na: true }), row(6, 'R604', 'futan', { validTo: '2028-07-31', rate: 1, checkedOn: '2027-07-05' }),
    row(7, 'R605', 'futan', { validTo: '2028-07-31', na: true, checkedOn: '2027-07-05' }),
    row(8, 'R606', 'futan', { validTo: '2027-07-31', na: true }), row(9, 'R606', 'futan', { validTo: '2028-07-31', na: true, checkedOn: '2027-07-05' }),
    row(10, 'R607', 'futan', { validTo: '2027-07-31', rate: 2 })
  ];
  const L = C.julyList(people, rows, today), by = (rid) => L.filter((x) => x.rid === rid)[0];
  t('(a) 割合どうしの変化は今までどおり changed', by('R601').changed === true && by('R601').prevNa === false);
  t('(b) 前の期の行に割合があり、一覧の期が対象外 → changed', by('R602').changed === true && by('R602').na === true && by('R602').prev === 2);
  t('(b) 前の期の行が無くマスタに割合があり、一覧の期が対象外 → changed', by('R603').changed === true && by('R603').prevFrom === 'master');
  t('(c) 前の期の行が対象外で、一覧の期に割合 → changed・prevNa', by('R604').changed === true && by('R604').prevNa === true && by('R604').prev === null && by('R604').now === 1);
  t('前の情報が無い方は対象外でも changed にしない', by('R605').changed === false && by('R605').prevNa === false);
  t('対象外→対象外は changed にしない', by('R606').changed === false && by('R606').prevNa === true);
  t('一覧の期の行がまだ無い方は changed にしない', by('R607').changed === false);
  t('julySummary の変わった数は (a)(b)(b)(c) の4', C.julySummary(L).changed === 4 && C.julySummary(L).all === 7 && C.julySummary(L).done === 6);
  const names = { R601: '架空 一郎', R602: '見本 花子', R603: '試験 二郎', R604: '模擬 三郎' };
  const line = C.noticeLine(L, (rid) => names[rid], C.termStart(C.listTermEnd(today)));
  t('知らせる1行: 「1割→2割」「2割→対象外」「対象外→1割」（対象外は割を付けない）・ほかの文は今までどおり',
    line === '負担割合証の切り替え（令和9年8月1日から）：割合が変わった方 4名（架空 一郎 様 1割→2割、見本 花子 様 2割→対象外、試験 二郎 様 2割→対象外、模擬 三郎 様 対象外→1割）。8月分の請求の前に、入居者マスタの負担割合を直してください。まだ確かめていない方が 1名 います。', line);
}

say('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
