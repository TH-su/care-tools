/* 入居者マスタの「書類の台帳」の決まり（res-paper-calc.js・2026-12-26 本人の依頼）の試験
   実行: node check/unit/res_paper_calc_test.js
   ★架空の番号・氏名・居宅だけ。動く書類の数え方そのもの（何日前から出すか）は共通 DB の試験（care-backend の 99_…_res_papers_test.sql）が確かめる。 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'res-paper-calc.js'));
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (info === undefined ? '' : ' → ' + JSON.stringify(info).slice(0, 500))); } };
const T = '2027-01-28';
const row = (rid, kind, o) => Object.assign({ id: 1, rid, kind, ym: '', got: '', until: '', st: '', na: false, rev: 1 }, o);
const base = () => ({ ok: true, ver: 1, today: T,
  people: [{ rid: '1', lv: '要介護3', office: 'みほん居宅', cm: '見本 一', tel: '000-0000-0001', fax: '' }, { rid: '2', lv: '要支援1', office: 'みほん　居宅', cm: '見本 二', tel: '', fax: '000-0000-0002' },
    { rid: '3', lv: '要介護1', office: '', cm: '', tel: '', fax: '' }, { rid: '4', lv: '自立', office: '', cm: '', tel: '', fax: '' }, { rid: '5', lv: '要介護2', office: 'たとえ居宅', cm: '例 花', tel: '', fax: '' }],
  rows: [row('1', 'plan', { got: '2026-02-01', until: '2027-01-31' }), row('2', 'mon', { got: '2026-07-20' }), row('4', 'keiyaku', { st: 'unsigned' }), row('5', 'teikyo', { ym: '2027-01', got: '2026-12-27' })],
  due: [{ rid: '2', kind: 'mon', ym: '', end: '2027-01-20' }, { rid: '1', kind: 'plan', ym: '', end: '2027-01-31' }, { rid: '4', kind: 'keiyaku', ym: '', end: null },
    { rid: '1', kind: 'teikyo', ym: '2027-02', end: '2027-02-01' }, { rid: '2', kind: 'teikyo', ym: '2027-01', end: '2027-01-01' }] });

console.log('■ 答えの形');
const V = C.norm(base());
t('読める答えは人・行・動く書類に分ける', V && V.people.length === 5 && Object.keys(V.rows).length === 4 && V.due.length === 5 && V.people[3].care === false);
t('形の違う答えは null', [null, {}, Object.assign(base(), { ok: false }), Object.assign(base(), { ver: 2 }), Object.assign(base(), { today: 'x' }), Object.assign(base(), { rows: null })].every((d) => C.norm(d) === null));
{
  const d = base(); d.rows.push(row('1', 'x'), row('1', 'plan', { rev: '1' }), row('1', 'plan', { ym: '2027-01' }), row('1', 'teikyo'), null); d.due.push({ rid: '99', kind: 'plan' }, { rid: '1', kind: 'x' }); d.people.push(null, { rid: '1' });
  const v = C.norm(d); t('形の違う行・在籍でない方・重なった方は捨てる', Object.keys(v.rows).length === 4 && v.due.length === 5 && v.people.length === 5);
}

console.log('■ 動く書類の並び');
const L = C.dueList(V, [{ rid: '5', kind: 'futan', end: '2027-02-20' }]);
t('過ぎた → 7日以内 → 予定日なし → 30日以内。提供票は入れない', L.map((x) => x.kind + ':' + x.level).join() === 'mon:over,plan:d7,keiyaku:nodate,futan:d30', L);
t('ほかの画面が持つ期限は own でない・状態を持つ', L[3].own === false && L[0].own === true && L[2].st === 'unsigned' && L[0].days === -8);
t('まだ記録の無い書類: 自立の方はケアプラン・モニタリングに数えない', JSON.stringify(C.blanks(V)) === JSON.stringify([{ kind: 'plan', n: 3 }, { kind: 'mon', n: 3 }, { kind: 'keiyaku', n: 4 }, { kind: 'juyo', n: 5 }, { kind: 'doi', n: 5 }, { kind: 'fukushi', n: 5 }]), C.blanks(V));

console.log('■ 証の期限・計画書の期限（読むだけ）');
const ce = C.certItems({ ok: true, today: T, people: [{ rid: '1', certEnd: '2027-01-10', copay: '1' }, { rid: '2', certEnd: '2027-03-10', copay: '1' }], rows: [{ id: 1, rid: '2', kind: 'iryo', validTo: '2027-02-10', rev: 1 }] });
t('証は切れた物と30日以内だけ', JSON.stringify(ce) === JSON.stringify([{ rid: '1', kind: 'cert', end: '2027-01-10' }, { rid: '2', kind: 'iryo', end: '2027-02-10' }]), ce);
const tr = C.trainItems({ ok: true, data: { rows: { 1: { latestPlanDate: '2026-11-01', nextDue: '2027-02-01' }, 2: { latestPlanDate: '2026-10-01', nextDue: '2027-01-01', stop: { reason: 'stopped', from: '2026-12-01' } }, 3: { latestPlanDate: '', nextDue: '2027-01-01' },
  4: { latestPlanDate: '2027-01-01', nextDue: '2027-04-01' }, 99: { latestPlanDate: '2026-01-01', nextDue: '2026-04-01' } } } }, V);
t('計画書は30日以内だけ・止めた方・計画の無い方・在籍でない方は入れない', JSON.stringify(tr) === JSON.stringify([{ rid: '1', kind: 'keikaku', end: '2027-02-01' }]), tr);
t('読めない時は null（0件と区別する）・まだ1件も無い時は空', C.certItems(null) === null && C.trainItems({ ok: false, error: 'shadow' }, V) === null && C.trainItems({ ok: true, data: null }, V).length === 0);

console.log('■ 提供票と居宅');
t('初めに出す月は25日から来月', C.firstMonth('2027-01-24') === '2027-01' && C.firstMonth('2027-01-25') === '2027-02' && C.firstMonth('2026-12-26') === '2027-01');
t('選べる月は先月・今月・来月（年をまたぐ）', C.months('2027-01-05').join() === '2026-12,2027-01,2027-02' && C.ymText('2027-02') === '2月分');
{
  const d = base(); d.people[4].adm = '2027-02'; d.people[2].adm = 'x';
  const v = C.norm(d), has = (ym) => C.offices(v, ym).some((o) => o.name === 'たとえ居宅');
  t('入居の月より前の提供票には並べない（記録のある月は出す・形の違う月は無いのと同じ）', !has('2026-12') && has('2027-01') && has('2027-02') && v.people[2].adm === '' && C.cell(v, v.people[4], 'teikyo', '2026-12') === '－');
  d.rows = []; d.due = [{ rid: '5', kind: 'teikyo', ym: '2027-02', end: '2027-02-01' }];
  t('来月入居の方だけの居宅にも、来月分を聞く文を出せる', C.asks(C.norm(d)).length === 1);
}
const G = C.offices(V, '2027-01');
t('居宅は空白の違いで割れない・まだの多い順・登録の無い方は最後・自立の方は入れない', G.map((o) => o.name + o.left + '/' + o.list.length).join() === 'みほん居宅2/2,たとえ居宅0/1,1/1' && G[0].tel === '000-0000-0001' && G[0].fax === '000-0000-0002', G);
const A = C.asks(V);
t('居宅へ聞く物は、ケアプラン・モニタリング・提供票だけを居宅ごとに', A.length === 1 && A[0].items.length === 4, A);
const nm = { 1: '見本 太郎', 2: '見本 花子' }, tx = C.askText(A[0], V, (r) => nm[r] || '', '架空ホーム');
t('聞く文: 居宅・方ごとに1行・目標の期間・月が入る', /^みほん居宅\nご担当者 様\n/.test(tx) && /架空ホームです。/.test(tx) && /・見本 花子 様：モニタリングの記録、1月分の提供票/.test(tx) && /・見本 太郎 様：次のケアプラン（今の目標の期間は 2027年1月31日 まで）、2月分の提供票/.test(tx), tx);
t('担当が1人ならその名前・施設名が読めない時は書かない・氏名が無い時は書き添える', /\n例 花 様\n/.test(C.askText(Object.assign({}, G[1], { items: [{ rid: '5', kind: 'mon', ym: '' }] }), V, () => '', '')) && !/です。/.test(C.askText(Object.assign({}, G[1], { items: [{ rid: '5', kind: 'mon', ym: '' }] }), V, () => '', '')) && /（氏名を読めない方）/.test(C.askText(A[0], V, () => '', '')));

console.log('■ 入力');
const F = (o) => Object.assign({ got: '', until: '', st: '', na: false }, o);
t('空にすると取り消し・対象外は印だけ', C.toSend('1', 'plan', F()).del === true && C.toSend('1', 'doi', F()).del === true && JSON.stringify(C.toSend('1', 'plan', F({ na: true }))) === '{"rid":"1","kind":"plan","na":true}' && JSON.stringify(C.toSend('1', 'doi', F({ st: 'na' }))) === '{"rid":"1","kind":"doi","na":true}');
t('そろった時は予定日を送らない・モニタリングは期限を送らない', JSON.stringify(C.toSend('1', 'doi', F({ st: 'done', until: '2027-02-01' }))) === '{"rid":"1","kind":"doi","st":"done"}' && C.toSend('1', 'mon', F({ got: T, until: T })).until === undefined);
t('行から作った入力は、触らなければ同じ', [row('1', 'plan', { got: T, until: '2027-06-30' }), row('1', 'plan', { na: true }), row('1', 'doi', { st: 'bring', until: T }), row('1', 'doi', { na: true }), null].every((r) => { const k = r ? r.kind : 'plan', f = C.formOf(r && C.normRow(r)); return C.same(k, f, C.formOf(r && C.normRow(r))) && C.check(k, f, T) === ''; }));
t('直す所の文', /届いた日も/.test(C.check('plan', F({ until: T }), T)) && /先の日/.test(C.check('mon', F({ got: '2027-01-29' }), T)) && /前に/.test(C.check('plan', F({ got: T, until: '2027-01-01' }), T)) && /確かめて/.test(C.check('mon', F({ got: '0027-01-01' }), T)) && /予定日/.test(C.check('doi', F({ st: 'bring', until: '2099-01-01' }), T)) && C.check('plan', F({ got: T, until: '2027-12-31' }), T) === '');

console.log('■ 表のマスと札');
const p = V.people;
t('表のマス', C.cell(V, p[0], 'plan') === '2027/1/31まで' && C.cell(V, p[1], 'mon') === '2026/7/20 届いた' && C.cell(V, p[3], 'plan') === '－' && C.cell(V, p[3], 'keiyaku') === '未署名' && C.cell(V, p[0], 'teikyo', '2027-01') === 'まだ' && C.cell(V, p[0], 'doi') === '記録なし');
t('札の文: 0の分は省く・両方0は空・形が違えば空', C.badgeText({ ok: true, due: 3, teikyo: 12 }) === '今週動く書類3・提供票まだ12' && C.badgeText({ ok: true, due: 0, teikyo: 2 }) === '提供票まだ2' && C.badgeText({ ok: true, due: 0, teikyo: 0 }) === '' && [null, {}, { ok: true, due: '1', teikyo: 0 }, { ok: true, due: -1, teikyo: 0 }, { ok: false, due: 1, teikyo: 1 }].every((d) => C.badgeText(d) === ''));
const code = fs.readFileSync(path.join(ROOT, 'res-paper-calc.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
t('時計・端末・通信に触らない', !/new Date\(|Date\.now|localStorage|sessionStorage|fetch\(|console\./.test(code));

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
