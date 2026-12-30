/* 入居者マスタの「認定の申請」の決まり（res-cert-calc.js・本人指示 2026-12-30）の試験
   実行: node check/unit/res_cert_calc_test.js
   守ること: 答えの形を確かめ、形の違う物は捨てる。「申請がまだ」「30日たっても結果が無い」は共通 DB の印を読むだけで数え直さない。
     順に記録する（申請した日と申請した人が先・新しい介護度と期間は結果と一緒）。氏名を扱わない。★架空の番号と日付だけ。 */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'res-cert-calc.js'));
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; process.stdout.write('  ✓ ' + n + '\n'); } else { fail++; process.stdout.write('  ✗ ' + n + (info === undefined ? '' : ' → ' + JSON.stringify(info)) + '\n'); } };
const TODAY = '2027-04-10';
const row = (o) => Object.assign({ id: 1, rid: 'a', kind: 'renew', base: '2027-05-31', by: 'cm', applied: '2027-03-01', survey: '', doctor: '', result: '', lv: '', start: '', end: '', late: false, inHist: false, rev: 1 }, o);
const ans = (people, rows) => ({ ok: true, ver: 1, today: TODAY, people, rows });
const P = [{ rid: 'a', lv: '要介護3', start: '2026-06-01', end: '2027-05-31', todo: false }, { rid: 'b', lv: '要支援1', start: '2026-07-01', end: '2027-06-05', todo: true },
  { rid: 'c', lv: '要介護1', start: '', end: '2027-04-20', todo: true }, { rid: 'd', lv: '要介護2', start: '', end: '', todo: false }];

process.stdout.write('■ 答えの形\n');
t('読めない答えは null', [null, {}, { ok: false }, ans(P, []).rows, Object.assign(ans(P, []), { ver: 2 }), Object.assign(ans(P, []), { today: 'x' }), Object.assign(ans(P, []), { rows: null })].every((d) => C.norm(d) === null));
{
  const V = C.norm(ans(P.concat([{ rid: 'a' }, null, { rid: '' }]), [row({}), row({ id: 2, rid: 'zz' }), row({ id: 3, kind: 'x' }), row({ id: 4, by: 'x' }), row({ id: 5, applied: '' }), row({ id: 6, rev: 'x' }),
    row({ id: 7, result: '2027-04-01' }), row({ id: 8, result: '2027-04-01', lv: '要介護1' }), row({ id: 9, rid: 'b', result: '2027-04-01', lv: '自立', start: '2027-01-01', end: '2027-02-01', late: true })]));
  t('同じ番号の2人目・名簿に無い方の行・形の違う行は捨てる', V.people.length === 4 && V.rows.map((r) => r.id).join() === '1,9', V.rows.map((r) => r.id));
  t('結果が自立の行は期間を持たない・結果があれば「30日」の印は付けない', V.rows[1].start === '' && V.rows[1].end === '' && V.rows[1].late === false);
}

process.stdout.write('■ 並べ方\n');
{
  const V = C.norm(ans(P, [row({ id: 1, rid: 'a', applied: '2027-03-25' }), row({ id: 2, rid: 'd', kind: 'change', base: '', applied: '2027-03-01', late: true }),
    row({ id: 3, rid: 'a', kind: 'change', applied: '2026-10-01', result: '2026-11-01', lv: '要介護3', start: '2026-10-01', end: '2027-05-31', inHist: true }),
    row({ id: 4, rid: 'd', applied: '2027-02-01', base: '2027-03-31', result: '2027-03-20', lv: '要介護2', start: '2027-04-01', end: '2028-03-31' }),
    row({ id: 5, rid: 'c', kind: 'change', applied: '2026-01-01', result: '2026-02-01', lv: '自立' })]));
  const L = C.items(V);
  t('申請がまだ（終わりの早い順）→ 30日結果なし → 結果待ち → 履歴へまだ → 済み（新しい順）', L.map((x) => x.key + '/' + x.rank).join() === 'new:renew:c/0,new:renew:b/0,id:2/1,id:1/2,id:4/3,id:3/4,id:5/4', L.map((x) => x.key + '/' + x.rank));
  t('進行中と済んだ申請に分ける（自立の結果は履歴に入れる期間が無いので済み）', C.active(L).length === 5 && C.closed(L).map((x) => x.row.id).join() === '3,5');
  t('申請がまだの方は、終わりまでの日数を持つ', L[0].left === 10 && L[1].left === 56 && L[0].row === null);
  t('更新の申請の終わりは、申請した時の認定の終わり', L.find((x) => x.key === 'id:4').end === '2027-03-31');
  t('区分変更を新しく記録できるのは、結果待ちの区分変更が無い方', C.canChange(V).join() === 'a,b,c');
  t('状態の文: 申請がまだ・結果待ち（次にすること）・30日結果なし・結果', C.stateText(L[0], TODAY) === '申請がまだ' && C.stateText(L[3], TODAY) === '申請済み（申請 2027/3/25・16日目）・認定調査の日がまだ'
    && C.stateText(L[2], TODAY).indexOf('30日たっても結果なし（申請 2027/3/1・40日目）') === 0 && C.stateText(L[4], TODAY) === '結果が届いた（2027/3/20・要介護2）・認定期間の履歴へまだ'
    && C.stateText(L[5], TODAY) === '結果が届いた（2026/11/1・要介護3）・履歴に入れた' && C.stateText(L[6], TODAY) === '結果が届いた（2026/2/1・自立）', L.map((x) => C.stateText(x, TODAY)));
  t('進み具合は入っている日の数', C.progress(null) === 0 && C.progress(L[3].row) === 1 && C.progress(L[4].row) === 2 && C.progress(row({ survey: '2027-03-05', doctor: '2027-03-06', result: '2027-04-01' })) === 4);
}

process.stdout.write('■ 入力\n');
{
  const f = (o) => Object.assign(C.formOf(null), o), ok = { by: 'cm', applied: '2027-04-01' };
  const bad = (o) => C.check(f(Object.assign({}, ok, o)), TODAY);
  t('申請した日と申請した人が先に要る', C.check(f({}), TODAY) === '申請した日を入れてください' && C.check(f({ applied: '2027-04-01' }), TODAY) === '申請した人を選んでください' && C.check(f(ok), TODAY) === '');
  t('先の日の申請・読めない日は止める', bad({ applied: '2027-04-11' }) === '申請した日が先の日になっています' && bad({ applied: '0027-04-01' }) === '申請した日を確かめてください');
  t('認定調査の日は先の日（予定）でもよい・遠すぎる日は止める', bad({ survey: '2027-05-01' }) === '' && bad({ survey: '2029-01-01' }) === '認定調査の日を確かめてください' && bad({ doctor: '1999-01-01' }) === '主治医意見書を頼んだ日を確かめてください');
  t('新しい介護度と期間は結果と一緒', C.check(f(Object.assign({}, ok, { lv: '要介護1' })), TODAY) === '新しい介護度と期間は、結果が届いた日と一緒に入れてください');
  t('結果は申請の後・今日まで・介護度と期間が要る', bad({ result: '2027-03-31' }) === '結果が届いた日が、申請した日より前になっています' && bad({ result: '2027-04-11' }) === '結果が届いた日が先の日になっています'
    && bad({ result: '2027-04-05' }) === '新しい介護度を選んでください' && bad({ result: '2027-04-05', lv: '要介護1' }) === '新しい認定期間の始まりと終わりを入れてください'
    && bad({ result: '2027-04-05', lv: '要介護1', start: '2028-06-01', end: '2027-06-01' }) === '新しい認定期間の終わりが、始まりより前になっています'
    && bad({ result: '2027-04-05', lv: '要介護1', start: '2027-06-01', end: '2040-01-01' }) === '新しい認定期間を確かめてください'
    && bad({ result: '2027-04-05', lv: '要介護1', start: '2027-06-01', end: '2028-05-31' }) === '' && bad({ result: '2027-04-05', lv: '自立' }) === '');
  const s1 = C.toSend('a', 'renew', f(Object.assign({}, ok, { lv: '要介護1', start: '2027-06-01' })), null);
  t('足す時は番号と種類を送り、結果の無い時は介護度と期間を送らない', s1.rid === 'a' && s1.kind === 'renew' && s1.lv === '' && s1.start === '' && !('id' in s1) && !('name' in s1), s1);
  const s2 = C.toSend('a', 'renew', f(Object.assign({}, ok, { result: '2027-04-05', lv: '自立', start: '2027-06-01', end: '2028-05-31' })), row({ id: 7, rev: 3 }));
  t('直す時は行の番号と版を送り、自立の時は期間を送らない', s2.id === 7 && s2.rev === 3 && !('rid' in s2) && s2.start === '' && s2.end === '', s2);
  t('同じ中身かどうか（結果の無い時の介護度は見ない）', C.same(f(ok), f(Object.assign({}, ok, { lv: '要介護1' }))) && !C.same(f(ok), f(Object.assign({}, ok, { survey: '2027-04-02' }))) && C.blank(f({})) && !C.blank(f(ok)));
}

process.stdout.write('■ 認定期間の履歴へ入れる行\n');
{
  const r = row({ kind: 'change', result: '2027-04-05', lv: '要介護4', start: '2027-04-01', end: '2028-03-31' });
  const hrow = C.histRow(r, TODAY, '見本');
  t('介護度・期間・結果の日・備考（区分変更）を入れる', hrow.value === '要介護4' && hrow.certStart === '2027-04-01' && hrow.certEnd === '2028-03-31' && hrow.changedAt === '2027-04-05' && /^区分変更/.test(hrow.note) && hrow.certDate === '', hrow);
  t('更新の備考は「更新認定」', /^更新認定/.test(C.histRow(row({ result: '2027-04-05', lv: '要介護4', start: '2027-06-01', end: '2028-05-31' }), TODAY).note));
  t('結果の無い行・自立の行は入れない', C.histRow(row({}), TODAY) === null && C.histRow(row({ result: '2027-04-05', lv: '自立' }), TODAY) === null && C.histRow(null, TODAY) === null);
  t('同じ始まりの行がもうあれば2回入れない', C.inHistory([{ certStart: '2027-04-01' }], r) && !C.inHistory([{ certStart: '2026-04-01' }, null], r) && !C.inHistory(null, r));
}

process.stdout.write('■ 札と入口の文\n');
t('数つきの文（0の分は省く）', C.countText({ ok: true, todo: 2, late: 1 }) === 'まだ2・30日結果なし1' && C.countText({ ok: true, todo: 0, late: 3 }) === '30日結果なし3' && C.countText({ ok: true, todo: 0, late: 0 }) === '');
t('札は両方0なら出さない・入口は0でも出す', C.badgeText({ ok: true, todo: 0, late: 0 }) === '' && C.badgeText({ ok: true, todo: 1, late: 0 }) === '認定の申請 まだ1' && C.entryText({ ok: true, todo: 0, late: 0 }) === '認定の申請' && C.entryText({ ok: true, todo: 1, late: 2 }) === '認定の申請（まだ1・30日結果なし2）');
t('形の違う答えは出さない', [null, {}, { ok: false, todo: 1, late: 1 }, { ok: true, todo: '1', late: 0 }, { ok: true, todo: -1, late: 0 }, { ok: true, todo: 1.5, late: 0 }, { ok: true, todo: 1 }].every((d) => C.countText(d) === null && C.badgeText(d) === '' && C.entryText(d) === null));

process.stdout.write('\n合格 ' + pass + ' / 不合格 ' + fail + '\n');
process.exit(fail ? 1 : 0);
