/* 「委員会・研修・訓練」の計算の部品（anp-calc.js・2026-12-26 本人指示）の試験
   実行: node check/unit/anp_calc_test.js
   守ること:
     ・ひな形は事業所の種類ごと。回数は施設情報（annualPlan）と画面の設定で直せ、崩れた値は読まずに場所だけを答える
     ・開いていない回を「開いた」と数えない。期限は予定の月の末日。見張りを始める日より前の回は数えない
     ・研修の対象は、その日に在籍している、その事業所の職員。出席・欠席・後から受けた記録は職員の番号だけで持つ
     ・後から受けた記録は、確かめの問い3問が全部合った時だけ
     ・紙に組む文字は全部エスケープする。もとにした資料には URL と確かめた日がある
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const path = require('path');
const A = require(path.join(__dirname, '..', '..', 'anp-calc.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 400) : '')); } }
const codes = (list) => list.map((i) => i.code);

say('1. 年度');
const fr = A.fyRange(2025, 4);
t('4月始まりの 2025年度は 2025-04-01〜2026-03-31・12か月', fr.from === '2025-04-01' && fr.to === '2026-03-31' && fr.months.length === 12 && fr.label === '2025年度', fr);
t('1月14日は前の年の年度・4月1日から次の年度', A.fyOf('2026-01-14', 4) === 2025 && A.fyOf('2026-04-01', 4) === 2026);
t('1月始まりにもできる', A.fyRange(2026, 1).from === '2026-01-01' && A.fyRange(2026, 1).to === '2026-12-31');

say('2. ひな形（事業所の種類ごと）');
const base = { cfg: A.normCfg({}), sec: null };
const fac = A.itemsFor('facility', base), vis = A.itemsFor('visit', base), day = A.itemsFor('day', Object.assign({ dayLocal: true }, base)), dayN = A.itemsFor('day', Object.assign({ dayLocal: false }, base));
t('住宅型有料老人ホームに身体拘束・虐待防止・感染・事故の委員会がある', ['c_restraint', 'c_abuse', 'c_infection', 'c_accident'].every((c) => codes(fac).includes(c)), codes(fac));
t('訪問介護に身体拘束の委員会・消火の訓練は入れない', !codes(vis).includes('c_restraint') && !codes(vis).includes('d_fire') && codes(vis).includes('t_abuse') && codes(vis).includes('d_bcp'), codes(vis));
t('運営推進会議は地域密着型の通所だけ', codes(day).includes('c_suishin') && !codes(dayN).includes('c_suishin') && !codes(fac).includes('c_suishin'));
t('身体拘束の委員会は3か月に1回（年4回）・消火の訓練は年2回', fac.find((i) => i.code === 'c_restraint').n === 4 && fac.find((i) => i.code === 'd_fire').n === 2);
t('どの項目にも根拠の場所が書いてある', fac.concat(vis, day).every((i) => Array.isArray(i.src) && i.src.length > 0 && typeof i.clause === 'string' && i.clause.length > 0), fac.concat(vis, day).filter((i) => !i.clause).map((i) => i.code));

say('3. 回数は施設情報と画面の設定で直せる');
const sec = { items: { t_abuse: { facility: 2 } }, lateDays: 45 };
t('形の合う施設情報は何も言わない', A.checkSection(sec).length === 0 && A.checkSection(null).length === 0);
t('施設情報の回数が効く', A.itemsFor('facility', { cfg: A.normCfg({}), sec }).find((i) => i.code === 't_abuse').n === 2);
t('画面の設定は施設情報より先', A.itemsFor('facility', { cfg: A.normCfg({ n: { t_abuse: { facility: 3 } } }), sec }).find((i) => i.code === 't_abuse').n === 3);
t('施設情報の回数は、ほかの事業所には効かない', A.itemsFor('visit', { cfg: A.normCfg({}), sec }).find((i) => i.code === 't_abuse').n === 1);
t('決まった回数に無い値は場所だけを答えて読まない', A.checkSection({ items: { t_abuse: { facility: 5 } } }).join() === 'annualPlan.items.t_abuse.facility' && A.itemsFor('facility', { cfg: A.normCfg({}), sec: { items: { t_abuse: { facility: 5 } } } }).find((i) => i.code === 't_abuse').n === 1);
t('知らない項目・委員会の周期・知らない鍵は断る（委員会は職員マスタで直す）', A.checkSection({ items: { zzz: { facility: 1 } } }).length === 1 && A.checkSection({ items: { c_restraint: { facility: 2 } } }).length === 1 && A.checkSection({ foo: 1 }).length === 1 && A.checkSection([]).length === 1);
t('崩れた画面の設定は既定に戻る', (() => { const c = A.normCfg({ start: 13, lateDays: 9999, n: { t_abuse: { facility: 7 } }, extra: [{ code: 'bad', type: 't', label: 'x' }] }); return c.start === 4 && c.lateDays === 0 && !c.n.t_abuse && c.extra.length === 0; })());
t('当事業所で足した研修が並ぶ', (() => { const c = A.normCfg({ extra: [{ code: 'u_abcd1234', type: 't', label: '食中毒の予防の研修' }], n: { u_abcd1234: { facility: 1 } } }); return codes(A.itemsFor('facility', { cfg: c, sec: null })).includes('u_abcd1234'); })());

say('4. 各回の予定と期限');
const fire = fac.find((i) => i.code === 'd_fire');
const held = { id: 'rec00001', kind: 'held', item: 'd_fire', date: '2025-05-20', body: { sites: ['facility'] } };
const s1 = A.slotsOf(fire, fr, [held], '2026-01-14', 'facility', '2025-04-01');
t('年2回は2つの回に分かれ、期限は予定の月の末日', s1.length === 2 && s1[0].due === '2025-05-31' && s1[1].due === '2025-11-30', s1.map((s) => [s.ym, s.due, s.state]));
t('開いた記録のある回は「開いた」・無い回で期限を過ぎたら「未開催」', s1[0].state === 'held' && s1[1].state === 'over');
t('記録が無ければ、どの回も「開いた」にならない（開催した記録を自動で作らない）', A.slotsOf(fire, fr, [], '2026-01-14', 'facility', '2025-04-01').every((s) => s.state !== 'held' && s.held.length === 0));
t('ほかの事業所だけで行った記録は数えない', A.slotsOf(fire, fr, [Object.assign({}, held, { body: { sites: ['day'] } })], '2026-01-14', 'facility', '2025-04-01')[0].state === 'over');
t('見張りを始める日より前の回は「未開催」に数えない', A.slotsOf(fire, fr, [], '2026-01-14', 'facility', '2026-01-01').every((s) => s.state !== 'over'));
t('予定の記録のある回は、期限の前なら「予定」', (() => { const inf = fac.find((i) => i.code === 't_accident'); const s = A.slotsOf(inf, fr, [{ id: 'rec00002', kind: 'plan', item: 't_accident', date: '2026-02-10', body: {} }], '2026-01-14', 'facility', '2025-04-01'); return s.length === 1 && s[0].state === 'plan' && s[0].plan.date === '2026-02-10'; })());
t('未来の日付の「開いた」記録は入れられない', A.checkRec({ kind: 'held', date: '2026-02-01', body: {}, today: '2026-01-14' }) !== '' && A.checkRec({ kind: 'held', date: '2025-06-01', body: { att: ['S0001'], tg: ['S0001'], discuss: 'x' }, today: '2026-01-14' }) === '');

say('5. 研修の対象・出欠・後から受けた記録');
const rows = [
  { id: 'S0001', name: '架空 甲', hireDate: '2020-01-01', retireDate: '', siteFacility: true, quals: [{ code: 'cw' }] },
  { id: 'S0002', name: '見本 乙', hireDate: '2025-05-01', retireDate: '', siteFacility: true, quals: [] },
  { id: 'S0003', name: '試験 丙', hireDate: '2025-12-01', retireDate: '', siteFacility: true, quals: [] },
  { id: 'S0004', name: '検証 丁', hireDate: '2019-01-01', retireDate: '2025-05-31', siteFacility: true, quals: [] },
  { id: 'S0005', name: '例示 戊', hireDate: '2019-01-01', retireDate: '', siteVisit: true, quals: [{ code: 'helper2' }] },
];
t('対象は、その日に在籍している、その事業所の職員だけ', A.targets(rows, ['facility'], '2025-06-18', []).join() === 'S0001,S0002', A.targets(rows, ['facility'], '2025-06-18', []));
t('対象外にした職員は入れない', A.targets(rows, ['facility'], '2025-06-18', ['S0002']).join() === 'S0001');
const rec = { id: 'rec00003', kind: 'held', item: 't_abuse', date: '2025-06-18', rev: 1, body: { sites: ['facility'], tg: ['S0001', 'S0002'], att: ['S0001'], late: [], quiz: [['a', 1], ['b', 0], ['c', 1]] } };
const at = A.attendance(rec, rows, []);
t('欠席は 対象 − 出席 − 後から受けた', at.absent.join() === 'S0002' && at.n === 2 && at.got === 1, at);
t('確かめの問いは3問で、1つでも違えば合格にしない', A.QUIZ_N === 3 && A.gradeQuiz(rec.body.quiz, [1, 0, 1]).ok === true && A.gradeQuiz(rec.body.quiz, [1, 1, 1]).ok === false && A.gradeQuiz(rec.body.quiz, [1, 0]).ok === false && A.gradeQuiz([['a', 1]], [1]).ok === false);
const lateBody = A.withLate(rec.body, 'S0002', '2025-07-01');
t('後から受けた記録は番号と日付だけで足す（氏名を持たない）', JSON.stringify(lateBody.late) === '[{"id":"S0002","on":"2025-07-01","ok":1}]' && !/乙/.test(JSON.stringify(lateBody)), lateBody);
t('受けた日: 出席は開いた日・後から受けた方はその日・受けていない方は空', A.receivedOn([rec], 't_abuse', 'S0001', fr.from, fr.to) === '2025-06-18' && A.receivedOn([rec], 't_abuse', 'S0002', fr.from, fr.to) === '' && A.receivedOn([Object.assign({}, rec, { body: lateBody })], 't_abuse', 'S0002', fr.from, fr.to) === '2025-07-01');
t('資格のある方は認知症介護基礎研修の対象外（職員マスタの資格の記号で見る）', A.hasCareQual(rows[0]) === true && A.hasCareQual(rows[1]) === false && A.hasCareQual({ quals: [{ code: 'cook' }] }) === false);
/* 認知症介護基礎研修の受けなくてよい資格（2026-12-26 に一次資料の原文で確かめた: 解釈通知 老企第25号・令和6年度 Q&A Vol.1 問155〜157・令和3年度 Q&A Vol.3 問4〜5） */
const qOther = (n) => A.hasCareQual({ quals: [{ code: 'other', label: n }] });
const Q_SKIP = ['看護師', '准看護師', '介護福祉士', '介護支援専門員', '実務者研修', '介護職員初任者研修', '生活援助従事者研修', '介護職員基礎研修', '訪問介護員養成研修一級課程', '訪問介護員養成研修二級課程', 'ホームヘルパー２級', 'ﾍﾙﾊﾟｰ2級', '訪問介護員 ２級', 'ヘルパー2級3級', '社会福祉士', '医師', '歯科医師', '薬剤師', '理学療法士', '作業療法士', '言語聴覚士', '精神保健福祉士', '管理栄養士', '栄養士', 'あん摩マッサージ指圧師', 'あん摩マッサージ師', 'あん摩マツサージ指圧師', 'はり師', 'きゅう師', '鍼灸師', '柔道整復師', '歯科衛生士', '認知症介護実践者研修', '認知症介護実践リーダー研修', '認知症介護指導者養成研修', '認知症介護実践研修（実践者研修）', '認知症実践者研修', '認知症介護基礎研修', '認知症介護基礎研修修了'];
/* 1つの名前に2つの資格が書いてある時は、どれか1つが当たれば外す（反証レビュー 2026-12-26） */
const Q_SKIP2 = ['訪問介護員（初任者研修）', 'ホームヘルパー（初任者研修修了）', 'ヘルパー（実務者研修修了）', '介護福祉士 社会福祉主事任用資格', '看護師（社会福祉主事）', '認知症サポーター 准看護師', 'ヘルパー3級 介護福祉士'];
const Q_KEEP = ['ヘルパー3級', '訪問介護員３級', '訪問介護員養成研修3級課程', 'ヘルパー', 'ガイドヘルパー', '社会福祉主事', '社会福祉士主事', '社会福祉主事任用資格', '認知症サポーター', '認知症ケア専門士', '喀痰吸引等基礎研修', '福祉用具専門相談員', '調理師', '介護助手', '看護助手', '獣医師', '医師事務作業補助者', 'リンパマッサージ', 'タイ古式マッサージ', '実践者研修', ''];
/* まだ資格でない・日本以外の国の資格・証明書で確かめる物は、名前に資格の語が入っていても外さない（令和3年度 問3・問7、令和6年度 問155・反証レビュー 2026-12-26） */
const Q_KEEP2 = ['ヘルパー3級 H12', '訪問介護員3級 平成12', 'ヘルパー3級 2011', '認知症介護基礎研修 未受講', '認知症介護基礎研修なし', '看護師免許なし', '介護福祉士以外', 'EPA介護福祉士候補者', '介護福祉士候補者', '看護師（フィリピン）', 'ベトナム看護師資格', '海外の介護福祉士', '初任者研修受講中', '実務者研修受講中', 'ヘルパー2級未修了', '介護福祉士取得見込み', '看護師免許申請中', '認知症介護実践者研修受講中', '認知症介護基礎研修受講予定', '介護福祉士養成施設卒業', '介護福祉士養成校卒'];
t('解釈通知と Q&A にある資格は、名前で受けなくてよいと分かる（全角の数字・漢数字の級・半角カナも）', Q_SKIP.every(qOther), Q_SKIP.filter((n) => !qOther(n)));
t('1つの名前に2つの資格が書いてあっても、資格のある方は受けなくてよいと分かる', Q_SKIP2.every(qOther), Q_SKIP2.filter((n) => !qOther(n)));
t('ヘルパー3級・社会福祉主事・認知症サポーター・民間の資格・級の無いヘルパー・ほかの基礎研修・資格でない名前は、対象のまま', Q_KEEP.every((n) => !qOther(n)), Q_KEEP.filter(qOther));
t('候補者・受講中・見込み・日本以外の国の資格・養成施設の卒業は、名前では外さない（人が確かめて対象外にする）', Q_KEEP2.every((n) => !qOther(n)), Q_KEEP2.filter(qOther));
t('名前の欄（name）で届いても同じ・CSV の「ヘルパー1・2級」が「・」で切れた形（ヘルパー1）も読む', A.hasCareQual({ quals: [{ code: 'other', name: '歯科衛生士' }] }) === true && A.hasCareQual({ quals: [{ code: 'other', name: 'ヘルパー3級' }] }) === false && qOther('ヘルパー1') === true && qOther('2級') === false);
t('職員マスタの選択肢で足した資格（記号だけ・名前なし）は見分けられないので、対象のまま（人が対象外にする）', A.hasCareQual({ quals: [{ code: 'x1' }] }) === false);
{
  /* 選択肢の名前（共通 DB の anp_staff の qualOpts・統合 0270）を付けてから見る */
  const M = A.qualOptMap([{ code: 'x1', label: ' 歯科衛生士 ' }, { code: 'x2', label: '手話通訳' }, { code: 'x3', label: 'ヘルパー3級' }, { code: 'cook', label: '看護師' }, { code: 'cw', label: '調理師' },
    { code: 'x1', label: '二重' }, { code: 'x 4', label: '看護師' }, { code: 'x5', label: '' }, { code: 5, label: '看護師' }, { code: 'x6', label: 9 }, null, 'x7', ['x8', '看護師'], { code: 'x9', label: 'あ'.repeat(61) }]);
  t('選択肢の表: 足した記号だけが入る（初めからある記号・形の違う物・二重・長すぎる名前は入れない・名前の前後の空白を除く）', JSON.stringify(M) === JSON.stringify({ x1: '歯科衛生士', x2: '手話通訳', x3: 'ヘルパー3級' }), M);
  t('選択肢の表: 配列でない・無い時は空の表（落ちない）', [undefined, null, {}, 'x', 5, { x1: '歯科衛生士' }].every((v) => Object.keys(A.qualOptMap(v)).length === 0));
  const named = (q, m) => A.hasCareQual({ quals: A.qualsNamed(q, m) });
  t('選択肢で足した資格: 名前が受けなくてよい資格なら外れ、そうでなければ対象のまま', named([{ code: 'x1' }], M) === true && named([{ code: 'x2' }], M) === false && named([{ code: 'x3' }], M) === false && named([{ code: 'x9' }], M) === false);
  t('初めからある記号は、選択肢で名前を書き換えられても記号で決まる（調理師 cook は対象・介護福祉士 cw は受けなくてよい）', named([{ code: 'cook' }], { cook: '看護師' }) === false && named([{ code: 'cw' }], { cw: '調理師' }) === true && named([{ code: 'none' }], { none: '医師' }) === false);
  const src = [{ code: 'x1', acquiredOn: '2020-01-01' }, { code: 'other', label: '手話通訳' }, { code: 'x2', label: '看護師' }, 'ヘルパー2級', null];
  const got = A.qualsNamed(src, M);
  t('名前を付けた写し: 元の並びは変えない・ほかの欄は残す・名前をもう持つ物と文字だけの資格はそのまま', got !== src && src[0].label === undefined && got[0].label === '歯科衛生士' && got[0].acquiredOn === '2020-01-01' && got[1] === src[1] && got[2] === src[2] && got[3] === 'ヘルパー2級' && got[4] === null && got.length === 5, got);
  t('名前を付けた写し: 表が無い・資格が配列でない時も落ちない', A.qualsNamed([{ code: 'x1' }]).length === 1 && A.qualsNamed([{ code: 'x1' }], null)[0].label === undefined && A.qualsNamed(null, M).length === 0 && A.qualsNamed('x', M).length === 0);
  t('名前を付けた写し: 表の継いだ鍵（toString など）を名前にしない', A.qualsNamed([{ code: 'toString' }, { code: 'constructor' }], M).every((x) => x.label === undefined)
    && A.qualsNamed([{ code: 'x1' }], Object.create({ x1: '看護師' }))[0].label === undefined);
  t('継いだ鍵と同じ記号（constructor・toString・__proto__ など）を、受けなくてよい資格と読まない', ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'].every((c) => A.hasCareQual({ quals: [{ code: c }] }) === false)
    && JSON.stringify(A.qualOptMap([{ code: 'constructor', label: '看護師' }, { code: 'toString', label: '医師' }])) === JSON.stringify({ constructor: '看護師', toString: '医師' }));
  t('選択肢の表: 境目（記号24字・名前60字は入る／25字・61字は入らない）', Object.keys(A.qualOptMap([{ code: 'a'.repeat(24), label: 'あ'.repeat(60) }])).length === 1 && Object.keys(A.qualOptMap([{ code: 'a'.repeat(25), label: '看護師' }, { code: 'x1', label: 'あ'.repeat(61) }])).length === 0);
  /* 初めからある記号の一覧は、職員マスタの既定の資格（staff-master-calc.js）と同じ */
  const SMC = require('../../staff-master-calc.js');
  const def = Object.keys((SMC.ENUMS || {}).qualCodes || {});
  t('初めからある資格の記号は、職員マスタの既定の資格と同じ（名前を付けない記号の一覧がずれていない）', def.length === 18 && def.every((c) => Object.keys(A.qualOptMap([{ code: c, label: '看護師' }])).length === 0), def);
}
{
  const its = { facility: A.itemsFor('facility', { cfg: A.normCfg({}), sec: A.sectionOf(null) }) };
  const nc = (q) => A.newcomers([{ id: 'S9001', name: '架空 新', hireDate: '2025-11-01', retireDate: '', siteFacility: true, quals: q }], its, [], '2026-01-14', { since: '2025-01-13', from: '2025-04-01', hireDays: 30, exemptOf: () => [] });
  const has = (q) => nc(q).some((p) => (p.list || []).some((x) => x.item === 't_dementia'));
  t('新しく入った方の一覧: ヘルパー3級の方には認知症介護基礎研修が並び、介護福祉士の方には並ばない', has([{ code: 'other', label: 'ヘルパー3級' }]) === true && has([{ code: 'cw' }]) === false, [nc([{ code: 'other', label: 'ヘルパー3級' }]), nc([{ code: 'cw' }])]);
}
t('資格の記号でも同じ（社会福祉主事 swshuji・調理師 cook は対象のまま・文字だけの資格も読む）', A.hasCareQual({ quals: [{ code: 'swshuji' }] }) === false && A.hasCareQual({ quals: [{ code: 'sw' }] }) === true && A.hasCareQual({ quals: ['ヘルパー2級'] }) === true && A.hasCareQual({ quals: ['ヘルパー3級'] }) === false && A.hasCareQual({ quals: [{ code: 'other', label: 'ヘルパー3級' }, { code: 'nurse' }] }) === true);
t('一次資料の一覧に、確かめた Q&A が2つとも載っている', ['qa6', 'qa3'].every((k) => A.sources('').some((x) => x.key === k && /^https:\/\/www\.mhlw\.go\.jp\//.test(x.url))));
t('退職した方は在籍に数えない', A.onAt(rows[3], '2025-06-01') === false && A.onAt(rows[3], '2025-05-31') === true);

say('6. 見張りの札の文');
t('0の方は省き、両方0・読めない時は出さない', A.badgeText({ ok: true, over: 2, staff: 3 }) === '未開催2・未受講3' && A.badgeText({ ok: true, over: 0, staff: 4 }) === '未受講4' && A.badgeText({ ok: true, over: 0, staff: 0 }) === '' && A.badgeText({ ok: false, over: 2 }) === '' && A.badgeText(null) === '');

say('7. 紙と案内の文');
const evil = '<img src=x onerror=alert(1)>';
const ys = A.yearSheet({ fyr: fr, facility: evil, printedOn: '2026-01-14', blocks: [{ title: evil, rows: [{ it: Object.assign({}, fire, { label: evil }), slots: s1 }] }] });
t('年度の一覧は文字を全部エスケープして組む', typeof ys === 'string' && ys.indexOf('<img') < 0 && ys.indexOf('&lt;img') >= 0 && /anps-year/.test(ys));
const rs = A.recSheet({ it: { code: 't_abuse', type: 't', label: evil }, rec: { kind: 'held', item: 't_abuse', date: '2025-06-18', body: { place: evil, lead: evil, content: evil, others: evil, discuss: evil, decide: evil, quiz: [[evil, 1], ['b', 0], ['c', 1]] } },
  att: { tg: ['S0001', 'S0002'], att: ['S0001'], late: [], absent: ['S0002'] }, nameOf: () => evil, files: [evil], facility: evil, printedOn: '2026-01-14', siteText: evil });
t('回の記録の紙もエスケープする', typeof rs === 'string' && rs.indexOf('<img') < 0 && /anps-rec/.test(rs));
const ss = A.staffSheet({ fyr: fr, title: evil, facility: evil, printedOn: '2026-01-14', items: [{ code: 't_abuse', label: evil }], rows: [{ name: evil, cells: { t_abuse: evil } }] });
t('受講の一覧もエスケープする', typeof ss === 'string' && ss.indexOf('<img') < 0 && /anps-staff/.test(ss));
const nt = A.notice({ type: 't', label: '虐待防止の研修', date: '2025-06-18', time: '14:00', place: '食堂', who: '全職員', content: '1. 種類' });
t('開催の案内は入れた日付・場所から組む', /【研修のお知らせ】虐待防止の研修/.test(nt) && /2025年6月18日（水）/.test(nt) && /食堂/.test(nt));
t('日付の無い案内は、日付を決めるよう書く', /日付を決めてください/.test(A.notice({ type: 'c', label: '感染対策委員会', date: '', content: '' })));

say('8. ひな形のもとにした資料');
const src = A.sources('熊本市');
t('どの資料にも https の URL と確かめた日がある', src.length >= 6 && src.every((s) => /^https:\/\//.test(s.url) && A.isDate(s.checked) && s.title), src.filter((s) => !/^https:/.test(s.url)).map((s) => s.key));
t('所在地の市が違う時は、市の資料に注意の印を付ける', src.every((s) => !s.other) && A.sources('架空市').some((s) => s.other));

say('10. 反証レビュー（2026-12-26）で見つけた数え方');
{
  const held = { id: 'rec00010', kind: 'held', item: 't_abuse', date: '2025-06-18', rev: 1, body: { sites: ['facility'], tg: ['S0001', 'S0002'], att: ['S0001'] } };
  const a1 = A.attendance(held, rows, ['S0002']);
  t('対象者を保存してある回でも、対象外にした方は欠席に数えない', a1.absent.length === 0 && a1.n === 1, a1);
  t('対象外にした方でも、出席していれば出席のまま', A.attendance(held, rows, ['S0001']).att.join() === 'S0001' && A.attendance(held, rows, ['S0001']).tg.indexOf('S0001') >= 0);
  t('対象外にした方は、受けていない一覧に出ない', A.followups([held], rows, '2026-01-14', { exemptOf: () => ['S0002'], typeOf: () => 't' }).length === 0
    && A.followups([held], rows, '2026-01-14', { exemptOf: () => [], typeOf: () => 't' }).length === 1);
  const noRoster = { id: 'rec00011', kind: 'held', item: 't_abuse', date: '2025-06-18', rev: 1, body: { sites: ['facility'], tg: [], att: [], others: '外部の方' } };
  t('名簿を読めずに保存した開催の回（対象者が空）は、後から在籍者の全員を欠席にしない', A.attendance(noRoster, rows, []).absent.length === 0, A.attendance(noRoster, rows, []));
  t('外した項目（知らない記号）の欠席は、受けていない一覧に数えない', A.followups([Object.assign({}, held, { item: 'u_gone0001' })], rows, '2026-01-14', {}).length === 0);
  /* 年度をまたいで後から受けた分は、開いた回の年度に数える（次の年度の分にしない） */
  const cross = { id: 'rec00012', kind: 'held', item: 't_abuse', date: '2026-03-20', rev: 1, body: { sites: ['facility'], tg: ['S0001', 'S0002'], att: ['S0001'], late: [{ id: 'S0002', on: '2026-04-10', ok: 1 }] } };
  const f25 = A.fyRange(2025, 4), f26 = A.fyRange(2026, 4);
  t('年度をまたいで後から受けた分は、開いた回の年度の分（受けた日はそのまま出す）', A.receivedOn([cross], 't_abuse', 'S0002', f25.from, f25.to) === '2026-04-10' && A.receivedOn([cross], 't_abuse', 'S0002', f26.from, f26.to) === '',
    [A.receivedOn([cross], 't_abuse', 'S0002', f25.from, f25.to), A.receivedOn([cross], 't_abuse', 'S0002', f26.from, f26.to)]);
  /* 新しく入った方: 1年を過ぎても、受けていない物がある間は一覧と数から消えない */
  const fac2 = A.itemsFor('facility', { cfg: A.normCfg({}), sec: A.sectionOf(null) });
  const old = [{ id: 'S0101', name: '模擬 己', hireDate: '2025-06-01', retireDate: '', siteFacility: true, quals: [] }];
  const nc1 = A.newcomers(old, { facility: fac2 }, [], '2026-12-26', { since: A.addDays('2026-12-26', -366), from: '2025-04-01' });
  t('入職から1年を過ぎても、受けていない研修がある方は残る（見張りの対象）', nc1.length === 1 && nc1[0].watch === true && nc1[0].list.some((x) => x.state === 'over'), nc1);
  const nc2 = A.newcomers(old, { facility: fac2 }, [], '2026-12-26', { since: A.addDays('2026-12-26', -366), from: '2026-04-01' });
  t('見張りを始める日より前に入って1年を過ぎた方は並べない', nc2.length === 0, nc2);
  const nc3 = A.newcomers([{ id: 'S0102', name: '模擬 庚', hireDate: '2026-02-01', retireDate: '', siteFacility: true, quals: [] }], { facility: fac2 }, [], '2026-12-26', { since: A.addDays('2026-12-26', -366), from: '2026-04-01' });
  t('見張りを始める日より前に入った1年以内の方は、並べるが数えない印（watch:false）', nc3.length === 1 && nc3[0].watch === false, nc3);
  /* 委員会の区切りが年度をまたぐ時（始める月を年度とずらした時）: 前の年度の日に開いた会議も、年度の最初の月のますに出す */
  const meet = { id: 'm1', code: 'abuse', status: 'held', date: '2027-02-20', body: {} };
  const cs = A.cmtSlots([{ from: '2026-12-01', to: '2027-05-31', held: [meet], skip: null }], [meet], A.fyRange(2027, 4), '2027-06-10', '2025-04-01');
  t('年度をまたぐ区切りの会議は、年度の最初の月のますに置く', cs.length === 1 && cs[0].state === 'held' && cs[0].ym === '2027-04' && cs[0].early === true, cs);
  const ys2 = A.yearSheet({ fyr: A.fyRange(2027, 4), blocks: [{ title: '見本', rows: [{ it: { type: 'c', label: '見本の委員会', n: 2 }, slots: cs }] }], facility: '見本', printedOn: '2027-06-10' });
  t('紙でも、前の年度の日付は年つきで最初の月に出す', /●2027\/2\/20/.test(ys2), ys2.slice(0, 200));
}

say('12. 過去の記録を表から貼ってまとめて入れる（2026-12-31 本人指示）');
{
  const items = A.itemsFor('facility', { cfg: A.normCfg({}), sec: null });
  const o = { items, today: '2026-01-14', site: 'facility', sites: ['facility', 'visit', 'day'], siteLabels: { facility: '見本ホーム', visit: '見本ヘルパー', day: '見本の里' }, exists: () => false };
  t('日付は 西暦・令和・平成 を読み、年の無い日付は読まない（年度を推し量らない）', A.pasteDate('2025/6/10') === '2025-06-10' && A.pasteDate('2025年6月10日') === '2025-06-10' && A.pasteDate('令和7年6月10日') === '2025-06-10' && A.pasteDate('R7.6.10') === '2025-06-10'
    && A.pasteDate('令和元年5月1日') === '2019-05-01' && A.pasteDate('２０２５／６／１０（火）') === '2025-06-10' && A.pasteDate('6/10') === '' && A.pasteDate('2025/2/30') === '' && A.pasteDate('') === '',
    [A.pasteDate('2025/6/10'), A.pasteDate('令和7年6月10日'), A.pasteDate('R7.6.10'), A.pasteDate('２０２５／６／１０（火）'), A.pasteDate('6/10')]);
  t('タブ区切りを ます に分け、"…" の中の改行とタブはそのまま読む。空の行は捨てる', JSON.stringify(A.pasteCells('a\tb\n\n"c\nd"\t"e""f"\n')) === JSON.stringify([['a', 'b'], ['c\nd', 'e"f']]), A.pasteCells('a\tb\n\n"c\nd"\t"e""f"\n'));
  t('タブが無ければカンマ区切り', JSON.stringify(A.pasteCells('2025/6/10,消防訓練')) === JSON.stringify([['2025/6/10', '消防訓練']]));
  t('種類は、当たる項目が1つの時だけ決める', A.matchItem('消防訓練', items).code === 'd_fire' && A.matchItem('身体拘束適正化委員会', items).code === 'c_restraint' && A.matchItem('虐待防止研修', items).code === 't_abuse' && A.matchItem('ＢＣＰ訓練', items).code === 'd_bcp',
    ['消防訓練', '身体拘束適正化委員会', '虐待防止研修', 'ＢＣＰ訓練'].map((n) => A.matchItem(n, items)));
  const amb = A.matchItem('感染症', items), none = A.matchItem('お花見', items);
  t('当たる項目が2つ以上・0 の時は決めず、人が選ぶ', amb.code === '' && amb.cands.length >= 2 && none.code === '' && none.cands.length === 0 && A.matchItem('', items).code === '', [amb, none]);
  t('名前がそのまま同じ項目は、その項目', items.every((it) => A.matchItem(it.label, items).code === it.code), items.filter((it) => A.matchItem(it.label, items).code !== it.code).map((it) => it.label));
  t('足した項目は名前で当てる', A.matchItem('口腔ケアの勉強会', items.concat([{ code: 'u_abc', type: 't', label: '口腔ケアの勉強会', n: 1 }])).code === 'u_abc');

  const text = ['開催日\t名称\tテーマ\t参加人数\t保管場所\t事業所',
    '令和7年5月20日\t消防訓練\t夜間想定の避難\t12名\t事務所の棚 青いファイル\t',
    '2025/6/10\t身体拘束適正化委員会\t\t6\t\t',
    '12/9\t虐待防止研修\t\t\t\t',
    '2025/9/12\t感染症\t\t多数\t\t',
    '2026/3/1\t消防訓練\t\t\t\t',
    '2025/5/20\t消防訓練\t\t\t\t',
    '2025/8/5\t虐待防止委員会\t\t\t\t全事業所',
    '2025/8/6\t虐待防止委員会\t\t\t\tどこか'].join('\n');
  const r = A.pasteRows(text, o), R = r.rows;
  t('見出しの行があれば列の名前で読む（別の呼び名も）', r.head === true && r.cols.join() === 'date,kind,title,count,where,site' && R.length === 8 && R[0].line === 2, r.cols);
  t('読めた行は 日付・種類・題・人数・場所・事業所 がそろう', R[0].date === '2025-05-20' && R[0].code === 'd_fire' && R[0].title === '夜間想定の避難' && R[0].count === '12' && R[0].where === '事務所の棚 青いファイル' && R[0].sites.join() === 'facility' && R[0].errs.length === 0 && !R[0].dup, R[0]);
  t('年の無い日付・数字でない人数・今日より後の日・読めない事業所は、直す所として出す', /読めません/.test(R[2].errs.join()) && /数字/.test(R[3].errs.join()) && /今日より後/.test(R[4].errs.join()) && /事業所/.test(R[7].errs.join()), R.map((x) => x.errs));
  t('同じ貼り付けの中の同じ日・同じ種類は「もう入っている」', R[5].dup === true && R[0].dup === false);
  t('事業所の欄は「全事業所」で全部', R[6].sites.join() === 'facility,visit,day');
  const r2 = A.pasteRows('2025/5/20\t消防訓練\n2025/6/10\t身体拘束適正化委員会', Object.assign({}, o, { exists: (code, date) => code === 'd_fire' && date === '2025-05-20' }));
  t('見出しが無ければ決まった順で読み、もう入っている回は印を付ける', r2.head === false && r2.rows.length === 2 && r2.rows[0].dup === true && r2.rows[1].dup === false && r2.rows[1].code === 'c_restraint', r2.rows);
  t('貼った行に無い回は1つも作らない（行の数は貼った行の数）', A.pasteRows('', o).rows.length === 0 && A.pasteRows('\n\n', o).rows.length === 0 && r2.rows.length === 2);
  /* 反証レビュー（2026-12-31）の指摘 */
  const g = (n, list) => A.matchItem(n, list || items);
  t('名前から選んだ行には印が付く（名前がそのまま同じ行には付かない）', R[0].guess === true && A.pasteRows('2025/5/20\t' + items.find((i) => i.code === 'd_fire').label, o).rows[0].guess === false);
  t('洪水の避難訓練・防災訓練は、消火の訓練に1つだけ当てない（人が選ぶ）', g('洪水避難訓練').code === '' && g('洪水避難訓練').cands.length >= 2 && g('防災訓練').code === '' && g('防災訓練').cands.length >= 2, [g('洪水避難訓練'), g('防災訓練')]);
  t('1人1回の研修と、種類の語が2つある名前・種類の語が無い名前は、自動で決めない', g('認知症ケア研修').code === '' && g('感染症研修及び訓練').code === '' && g('事故防止委員会・研修').code === '' && g('虐待').code === '', [g('認知症ケア研修'), g('感染症研修及び訓練'), g('虐待')]);
  t('あいまいな見出し（場所・内容・出席・名前・区分）は列に当てない', A.pasteRows('開催日\t名称\t場所\t内容\n2025/5/20\t消防訓練\t2階会議室\t避難', o).rows[0].where === '' && A.pasteRows('開催日\t名称\t場所\t内容\n2025/5/20\t消防訓練\t2階会議室\t避難', o).rows[0].title === '');
  t('閉じていない " があっても、後ろの行を1ますに飲み込まない', A.pasteCells('"a\tb\nc\td').length === 2, A.pasteCells('"a\tb\nc\td'));
  const by = { facility: items, visit: A.itemsFor('visit', { cfg: A.normCfg({}), sec: null }), day: A.itemsFor('day', { cfg: A.normCfg({}), sec: null }) };
  const o2 = Object.assign({}, o, { itemsBySite: by, single: (c) => /^c_(abuse|restraint|infection|accident)$/.test(c) });
  const rs = A.pasteRows(['2025/5/20\tBCP研修\t\t\t\t', '2025/5/20\tBCP研修\t\t\t\t全事業所', '2025/8/5\t虐待防止委員会\t\t\t\t', '2025/8/5\t虐待防止委員会\t\t\t\t訪問', '2025/7/1\t身体拘束適正化委員会\t\t\t\t訪問'].join('\n'), o2).rows;
  t('事業所の欄が違っても、同じ日の同じ研修（事業所が重なる）・同じ委員会は「もう入っている」', !rs[0].dup && rs[1].dup && !rs[2].dup && rs[3].dup, rs.map((x) => [x.code, x.sites, x.dup]));
  t('行の事業所に無い種類は、無い事業所を答える', rs[4].code === '' || A.siteMiss(rs[4], by).join() === 'visit' ? true : false, rs[4]);
  t('事業所に無い種類の見分け（siteMiss）', A.siteMiss({ code: 'c_restraint', sites: ['facility', 'visit'] }, by).join() === 'visit' && A.siteMiss({ code: 't_abuse', sites: ['facility', 'visit'] }, by).length === 0);
  const nest = Object.assign({}, o, { siteLabels: { facility: 'ひまわり', visit: 'ヘルパーひまわり', day: 'デイサービスひまわり' } });
  t('呼び名が入れ子でも、書いた事業所だけに当てる', A.pasteRows('2025/5/20\t消防訓練\t\t\t\tデイサービスひまわり', nest).rows[0].sites.join() === 'day' && A.pasteRows('2025/5/20\t消防訓練\t\t\t\tひまわり', nest).rows[0].sites.join() === 'facility'
    && A.pasteRows('2025/5/20\t消防訓練\t\t\t\tひまわり・デイサービスひまわり', nest).rows[0].sites.join() === 'facility,day');
  const big = Array.from({ length: A.PASTE_MAX + 7 }, (_, i) => '2025/5/20\t消防訓練').join('\n');
  t('多すぎる行は読まず、読まなかった数を答える', A.pasteRows(big, o).rows.length === A.PASTE_MAX && A.pasteRows(big, o).more === 7);
  const note = A.paperNote({ title: '夜間想定の避難', count: '12', where: '事務所の棚', note: '消防署の立ち会い' });
  t('題・出席の人数・記録の場所は決まった行で書き、同じ形で読み戻せる', note === '題：夜間想定の避難\n出席：12名\n記録の場所：事務所の棚\n消防署の立ち会い' && JSON.stringify(A.paperParse(note)) === JSON.stringify({ title: '夜間想定の避難', count: '12', where: '事務所の棚', note: '消防署の立ち会い' }), [note, A.paperParse(note)]);
  t('前に入れたメモ（決まった行の無い文）はそのままメモとして読む', A.paperParse('紙で保管').note === '紙で保管' && A.paperParse('紙で保管').where === '' && A.paperNote({}) === '');
  t('紙の委員会の記録は、話し合った事が決まった文で始まる「開催した」会議だけ', A.isPaperMeet({ status: 'held', body: { discuss: A.PAPER + '\n題：見本' } }) && !A.isPaperMeet({ status: 'plan', body: { discuss: A.PAPER } }) && !A.isPaperMeet({ status: 'held', body: { discuss: '話し合った' } })
    && A.paperMeetText({ status: 'held', body: { discuss: A.PAPER + '\n題：見本' } }) === '題：見本');
  const ask = A.askSheetText(items, '見本ホーム').split('\n');
  const need = items.filter((i) => !i.once && i.n).reduce((a, i) => a + i.n, 0);
  t('記入用の表は、貼り付けの口と同じ見出しで、決まった回数の分の行（開いた日・題・人数・場所は空）', ask[0] === '開いた日\t種類\t題\t出席の人数\t記録のある場所\t事業所' && ask.length === need + 1 && ask.slice(1).every((l) => { const c = l.split('\t'); return c[0] === '' && c[1] && c[2] === '' && c[3] === '' && c[4] === '' && c[5] === '見本ホーム'; }), ask.slice(0, 3));
  const back = A.pasteRows(ask.join('\n'), o);
  t('書く前の記入用の表を貼っても、入れられる行は無い（開いた日が無い）', back.head && back.rows.length === need && back.rows.every((x) => x.errs.length > 0 && x.code), back.rows.filter((x) => !x.errs.length || !x.code).slice(0, 2));
}

say('13. 見張りを始める日の前と後（2026-12-31 本人指示）');
{
  const items = A.itemsFor('facility', { cfg: A.normCfg({}), sec: null });
  const fire = items.find((i) => i.code === 'd_fire'), ab = items.find((i) => i.code === 't_abuse');
  const mk = (wf) => ({ facility: [fire, ab].map((it) => ({ it, slots: A.slotsOf(it, A.fyRange(2025, 4), [], '2026-01-14', 'facility', wf) })), day: [{ it: fire, slots: A.slotsOf(fire, A.fyRange(2025, 4), [], '2026-01-14', 'day', wf) }] });
  const now = A.overList(mk('2026-01-01')), was = A.overList(mk('2025-04-01'));
  t('見張りの日を前にすると、期限を過ぎた回が増える', now.length === 0 && was.length > 0, [now.length, was.length]);
  t('同じ項目・同じ期限は、複数の事業所でも1回（札と同じ数え方）', was.filter((x) => x.code === 'd_fire').every((x) => x.sites.join() === 'facility,day') && new Set(was.map((x) => x.code + x.due)).size === was.length, was);
  t('期限の順に並ぶ', was.every((x, i) => !i || was[i - 1].due <= x.due));
  const d = A.overDiff(now, was), d2 = A.overDiff(was, now);
  t('前と後の違いは、新しく数える回と数えなくなる回', d.add.length === was.length && d.drop.length === 0 && d2.add.length === 0 && d2.drop.length === was.length && A.overDiff(was, was).add.length === 0);
}

say('14. 年度の実施状況の一覧（A4 縦1枚・2026-12-31 本人指示）');
{
  const items = A.itemsFor('facility', { cfg: A.normCfg({}), sec: null });
  const fire = items.find((i) => i.code === 'd_fire'), ab = items.find((i) => i.code === 't_abuse'), dem = items.find((i) => i.once);
  const recs = [{ id: 'rec00101', kind: 'held', item: 'd_fire', date: '2025-05-20', rev: 1, body: { sites: ['facility'], tg: ['S0001'], att: ['S0001'] } },
    { id: 'rec00102', kind: 'past', item: 'd_fire', date: '2025-11-18', rev: 1, body: { sites: ['facility'], note: A.paperNote({ title: '夜間想定', count: '9', where: '事務所の棚' }) } }];
  const fr25 = A.fyRange(2025, 4), opt = { fyr: fr25, today: '2026-01-14', nFiles: () => 0 };
  const rowF = { it: fire, slots: A.slotsOf(fire, fr25, recs, '2026-01-14', 'facility', '2025-04-01') };
  const sF = A.statusRow(rowF, opt);
  t('開いた回数・開いた日・記録の形を数える（画面の記録と、場所の書いてある過去の記録）', sF.all === 2 && sF.held === 2 && sF.dates.join() === '2025-05-20,2025-11-18' && sF.rec.app === 1 && sF.rec.where === 1 && sF.rec.none === 0 && sF.next === '済' && !sF.late, sF);
  t('添付のある過去の記録は「添付」、メモだけの過去の記録は「メモ」、何も無い過去の記録は「無」', A.recKind(recs[1], 2) === 'file' && A.recKind({ kind: 'past', body: { note: '紙で保管' } }, 0) === 'memo' && A.recKind({ kind: 'past', body: { note: '' } }, 0) === 'none' && A.recKind(recs[0], 0) === 'app' && A.recKind(null, 0) === 'none'
    && A.recKind({ status: 'held', body: { discuss: A.PAPER + '\n記録の場所：書庫' } }, 0) === 'where' && A.recKind({ status: 'held', body: { discuss: '話し合った事' } }, 0) === 'app');
  t('記録の有無の文', A.statusRecText(sF.rec) === '有2（画面1・場所1）' && A.statusRecText({ app: 0, file: 0, where: 0, none: 0 }) === '—' && A.statusRecText({ app: 1, file: 0, where: 0, none: 2 }) === '有1（画面1）／無2' && A.statusRecText({ app: 0, file: 0, where: 0, none: 1 }) === '無1' && A.statusRecText({ app: 0, file: 0, where: 0, memo: 2, none: 0 }) === '有2（メモ2）');
  const rowA = { it: ab, slots: A.slotsOf(ab, fr25, [], '2026-01-14', 'facility', '2025-04-01') };
  const sA = A.statusRow(rowA, opt);
  t('開いていない回は「開いた」に数えず、期限を過ぎた回は未開催と期限を出す', sA.held === 0 && sA.dates.length === 0 && (sA.late ? /^未開催（期限 /.test(sA.next) : /予定$/.test(sA.next)), sA);
  const fire1 = Object.assign({}, fire, { n: 1 });
  const sD = A.statusRow({ it: fire1, slots: A.slotsOf(fire1, fr25, [], '2026-01-14', 'facility', '2025-04-01') }, opt);
  t('基準に回数がある物を違う回数にした時は ※ でなく ＊（基準に定めが無い物と分ける）', fire.fixed === true && sF.own === false && sF.diff === false && sD.diff === true && sD.own === false && sA.diff === false, [sF.own, sF.diff, sD.own, sD.diff]);
  t('見張りを始める日より前の回は、開いた回数の分母に数えない（年間の表と同じ）', A.statusRow({ it: fire, slots: A.slotsOf(fire, fr25, [], '2026-01-14', 'facility', '2025-12-01') }, opt).all === A.rowSum(A.slotsOf(fire, fr25, [], '2026-01-14', 'facility', '2025-12-01')).all);
  t('1人1回の研修は回数を数えず、受講の一覧へ案内する', !!dem && A.statusRow({ it: dem, slots: [] }, opt).next === '受講の一覧で確かめる' && A.mineText(dem) === '1人1回');
  const evil = '<img src=x onerror=1>';
  const html = A.statusSheet({ fyr: fr25, today: '2026-01-14', facility: evil, printedOn: '2026-01-14', muni: '', nFiles: () => 0,
    blocks: [{ title: evil, rows: [rowF, { it: Object.assign({}, ab, { label: evil, clause: evil }), slots: rowA.slots }, { it: dem, slots: [] }] }] });
  t('紙は文字を全部エスケープして組む', html.indexOf('<img') < 0 && html.indexOf('&lt;img') >= 0 && /class="anps anps-st d0"/.test(html));
  t('紙に 決まった回数・開いた回数・次の予定・記録の有無・根拠 の列がある', ['決まった回数', '開いた回数（開いた日）', '次の予定', '記録の有無', '根拠'].every((w) => html.indexOf('>' + w + '<') >= 0));
  t('根拠の基準の条は番号で引き、紙の下に並べる（同じ条は同じ番号）', /<b>根拠の基準の条<\/b>/.test(html) && html.indexOf('(1) ' + fire.clause.replace(/&/g, '&amp;')) >= 0 && (html.match(/<td class="r">\d+<\/td>/g) || []).length === 3);
  t('紙の下に、ひな形の一次資料の題と確かめた日がある', html.indexOf('確かめた日 ' + A.CHECKED.slice(0, 4) + '年') >= 0 && fire.src.every((k) => html.indexOf(A.sources('').find((x) => x.key === k).title.replace(/&/g, '&amp;')) >= 0), html.slice(-600));
  t('紙に氏名・職員の番号・メモの中身（題・場所の文）は入らない', !/S0001|夜間想定|事務所の棚/.test(html));
  const many = Array.from({ length: 50 }, () => rowA);
  t('行が多い時は字の大きさの級を下げる（縮小の指定は使わない）', /anps-st d3"/.test(A.statusSheet({ fyr: fr25, today: '2026-01-14', blocks: [{ title: '見本', rows: many }], nFiles: () => 0 })) && !/zoom|scale\(/.test(html));
}

say('15. いつから必要になったか・（未記録）の旗（2027-01-01 本人指示）');
{
  const all = { cfg: A.normCfg({}), sec: null, dayLocal: true, all: true };
  const S3 = { facility: A.itemsFor('facility', all), visit: A.itemsFor('visit', all), day: A.itemsFor('day', all) };
  const at = (site, code) => S3[site].find((i) => i.code === code);
  /* 事業所 項目 種類 努力義務の開始 必要になった日 資料の鍵 条に入る語 */
  const R = (codes, sites, kind, soft, must, src, word) => codes.split(' ').flatMap((c) => sites.split(' ').map((s) => [s, c, kind, soft, must, src, word]));
  const T = [].concat(
    R('c_infection t_infection d_infection', 'visit day', 'rule', '2021-04-01', '2024-04-01', 'r3', '附則第4条'),
    R('t_bcp d_bcp', 'visit day', 'rule', '2021-04-01', '2024-04-01', 'r3', '附則第3条'),
    R('c_abuse t_abuse', 'visit day', 'rule', '2021-04-01', '2024-04-01', 'r3', '附則第2条'),
    R('t_dementia', 'day', 'rule', '2021-04-01', '2024-04-01', 'r3', '附則第5条'),
    R('t_harassment', 'visit day', 'rule', '', '2021-04-01', 'r3', '経過措置なし'),
    R('d_disaster', 'day', 'old', '', '2016-04-01', 's37v16', '第103条'),
    R('c_suishin', 'day', 'rule', '', '2016-04-01', 's34v', '第34条'),
    R('c_restraint t_restraint', 'facility', 'guide', '', '2018-07-01', 'y30', '老発0402第1号'),
    R('c_abuse c_infection t_infection d_infection t_bcp d_bcp t_dementia t_harassment d_disaster t_abuse', 'facility', 'guide', '', '2021-07-01', 'y3', '老発0401第14号'),
    R('c_accident t_accident c_kondan d_emergency', 'facility', 'old', '', '2018-07-01', 'y30', '改正の前からある定め'),
    R('d_fire', 'facility day', 'old', '', '2017-04-01', 'fire17', '第3条第10項'),
    R('d_flood', 'facility day', 'rule', '', '2017-06-19', 'flood17', '第15条の3'));
  const bad = T.filter(([s, c, kind, soft, must, src, word]) => { const i = at(s, c), v = i && i.since; return !v || v.kind !== kind || v.soft !== soft || v.must !== must || v.from !== (c === 't_harassment' ? '' : must) || v.src !== src || v.clause.indexOf(word) < 0; });
  t('項目と事業所ごとの 種類・努力義務の開始・必要になった日・資料が、確かめた表のとおり', bad.length === 0, bad);
  const listed = new Set(T.map((x) => x[0] + '|' + x[1]));
  t('ひな形の項目は、どれにも時期がある（表に無い項目が増えていない）', Object.keys(S3).every((s) => S3[s].every((i) => listed.has(s + '|' + i.code))) && T.length === S3.facility.length + S3.visit.length + S3.day.length, [T.length, S3.facility.length, S3.visit.length, S3.day.length]);
  const notes = { 't_dementia|day': '新しく入った方は採用後1年まで（解釈通知）', 't_harassment|visit': '義務は方針の明確化と周知・啓発。研修の回数は当事業所の決め', 't_harassment|day': '義務は方針の明確化と周知・啓発。研修の回数は当事業所の決め',
    't_abuse|facility': '定期的な研修の形になった日。虐待防止の研修そのものは前からある', 'd_flood|facility': '市の地域防災計画に名前が載った施設だけ。訓練の結果の報告は令和3年7月15日から', 'd_flood|day': '市の地域防災計画に名前が載った施設だけ。訓練の結果の報告は令和3年7月15日から' };
  t('添える一言は、決めた項目だけに付く', Object.keys(S3).every((s) => S3[s].every((i) => i.since.note === (notes[i.code + '|' + s] || ''))));
  const own = A.itemsFor('day', { cfg: A.normCfg({ extra: [{ code: 'u_abcd1234', type: 't', label: '見本の研修' }], n: { u_abcd1234: { day: 1 } } }), sec: null, cmtMonths: () => 3,
    cmtDefs: [{ code: 'x1', label: '見本の委員会', kind: 'committee', sites: ['day'] }, { code: 'restraint', label: '身体拘束', kind: 'committee', sites: ['facility', 'day'] }] });
  t('事業所で足した項目・ひな形でその事業所に無い委員会には、時期を付けない（ほかの事業所の日を流用しない）', ['u_abcd1234', 'c_x1', 'c_restraint'].every((c) => own.some((i) => i.code === c && i.since === null)), own.map((i) => [i.code, i.since]));

  t('和暦: 令和は 2019-05-01 から・平成は 1989-01-08 から・1年目は元年', A.wareki('2024-04-01') === '令和6年4月1日' && A.wareki('2019-05-01') === '令和元年5月1日' && A.wareki('2019-04-30') === '平成31年4月30日' && A.wareki('1989-01-08') === '平成元年1月8日' && A.wareki('') === '' && A.wareki('2024-02-30') === '');
  t('長い文: 義務（努力義務あり・なし）', A.sinceText(at('visit', 'c_abuse')) === '令和6年4月1日から義務（令和3年4月1日から令和6年3月31日までは努力義務）' && A.sinceText(at('day', 'c_suishin')) === '平成28年4月1日から義務', A.sinceText(at('visit', 'c_abuse')));
  t('長い文: 国の指針', A.sinceText(at('facility', 't_bcp')) === '令和3年7月1日から（国の指針の適用日）');
  t('長い文: 前からある定め（確かめた日あり・なし）', A.sinceText(at('facility', 'c_accident')) === '前からある定め（始まりの日は未確認。平成30年7月1日には定めあり）' && A.sinceText({ since: { kind: 'old', soft: '', must: '', from: '', note: '' } }) === '前からある定め（始まりの日は未確認）');
  t('長い文: 一言は全角の空白1つの後に続く・時期の無い項目は空', A.sinceText(at('day', 't_dementia')) === '令和6年4月1日から義務（令和3年4月1日から令和6年3月31日までは努力義務）　新しく入った方は採用後1年まで（解釈通知）' && A.sinceText({ since: null }) === '');
  t('短い文', A.sinceShort(at('visit', 't_bcp')) === '2024年4月から義務' && A.sinceShort(at('facility', 't_bcp')) === '2021年7月から（指針）' && A.sinceShort(at('facility', 'd_fire')) === '前からある定め' && A.sinceShort({ since: null }) === '');

  /* ハラスメント防止の研修: 基準の定めは方針の明確化と周知・啓発で、研修の開催ではない。時期は出すが（未記録）は出さない */
  const har = ['facility', 'visit', 'day'].map((st) => at(st, 't_harassment'));
  t('ハラスメント防止の研修は、時期の文は出すが、（未記録）を出し始める日は持たない', har.every((x) => x.since && x.since.must && x.since.from === '' && A.sinceText(x) !== ''), har.map((x) => x.since));
  t('ハラスメント防止の研修の過去の回は、どの年度でも（未記録）の旗が付かない', [2021, 2022, 2024].every((fy) => A.slotsOf(har[1], A.fyRange(fy, 4), [], '2026-01-14', 'visit', '2025-04-01').every((x) => x.state === 'off' && !x.need)));
  const src = A.sinceSources();
  t('時期の資料には URL と確かめた日があり、項目の資料の鍵が全部ある', src.every((x) => /^https:\/\//.test(x.url) && x.title && x.checked === '2027-01-01') && T.every((x) => src.some((y) => y.key === x[5])) && A.SINCE_CHECKED === '2027-01-01', src.map((x) => x.key));
  t('ひな形のもとにした資料（紙に出る物）は前のまま', A.sources('').length === 11 && A.CHECKED === '2026-12-26' && !src.some((x) => A.sources('').some((y) => y.key === x.key)));

  /* 研修・訓練の回: 今日 2026-01-14・見張りを始める日 2025-04-01 */
  const TD = '2026-01-14', WF = '2025-04-01', bcp = at('visit', 't_bcp'), fireD = at('day', 'd_fire');
  const slot = (it, fy, recs, wf) => A.slotsOf(it, A.fyRange(fy, 4), recs || [], TD, 'visit', wf === undefined ? WF : wf);
  const y24 = slot(bcp, 2024), y23 = slot(bcp, 2023);
  t('必要になった日より後・見張りより前の記録の無い回は off で旗つき（2024年11月）', y24.length === 1 && y24[0].state === 'off' && y24[0].need === true && y24[0].ym === '2024-11', y24);
  t('必要になった日より前の回には旗を付けない（2023年11月＝努力義務の間）', y23.length === 1 && y23[0].state === 'off' && !y23[0].need, y23);
  const ab24 = Object.assign({}, bcp, { mon: 3 });
  t('期限が必要になった日の前の日なら旗なし・その月の末なら旗あり', !slot(ab24, 2023)[0].need && slot(ab24, 2023)[0].due === '2024-03-31' && slot(Object.assign({}, bcp, { mon: 4 }), 2024)[0].due === '2024-04-30' && slot(Object.assign({}, bcp, { mon: 4 }), 2024)[0].need === true);
  t('開いた記録があれば「開いた」で旗なし', (() => { const s = slot(bcp, 2024, [{ id: 'rec00901', kind: 'past', item: 't_bcp', date: '2024-11-20', body: { sites: ['visit'] } }]); return s[0].state === 'held' && !s[0].need; })());
  t('見張りの中の未開催・これからの回には旗を付けない', slot(bcp, 2025)[0].state === 'over' && !slot(bcp, 2025)[0].need && slot(bcp, 2026).every((s) => s.state !== 'off' && !s.need));

  /* 旗の有無で、札・年度の進み・紙の数が変わらない（時期を外した同じ項目と比べる） */
  const mk = (strip) => { const o = {}; ['facility', 'visit', 'day'].forEach((site) => { o[site] = [];
    for (let fy = 2018; fy <= 2026; fy++) S3[site].filter((i) => i.n && !i.once).forEach((i) => { const it = strip ? Object.assign({}, i, { since: null }) : i; o[site].push({ it, slots: A.slotsOf(it, A.fyRange(fy, 4), [], TD, site, '2024-10-01') }); }); }); return o; };
  const w1 = mk(false), w0 = mk(true), rows = (o) => [].concat(o.facility, o.visit, o.day);
  const sum = (o) => JSON.stringify({ st: rows(o).map((r) => r.slots.map((s) => s.state)), sum: rows(o).map((r) => A.rowSum(r.slots)), row: rows(o).map((r) => A.statusRow(r, { today: TD })), watch: A.watch({ rowsBySite: o, followups: [], newcomers: [], today: TD }), over: A.overList(o) });
  t('状態・年度の進み・実施状況・見張りの数・未開催の一覧は、旗の有無で変わらない', rows(w1).some((r) => r.slots.some((s) => s.need)) && !rows(w0).some((r) => r.slots.some((s) => s.need)) && sum(w1) === sum(w0) && A.watch({ rowsBySite: w1, followups: [], newcomers: [], today: TD }).over > 0);
  /* 決まりから書いた固定の値: 今日 2026-01-14・見張りを始める日 2024-10-01。消火の訓練は5月と11月・訪問の BCP の研修は11月（2018〜2026年度）。* は旗 */
  const st = (it, site) => { const o = []; for (let fy = 2018; fy <= 2026; fy++) o.push(A.slotsOf(it, A.fyRange(fy, 4), [], TD, site, '2024-10-01').map((s) => s.state + (s.need ? '*' : '')).join('+')); return o.join(' '); };
  t('消火の訓練: 見張りより前は off（2018年度から旗）・見張りの後は未開催・先の回は予定', st(at('facility', 'd_fire'), 'facility') === 'off*+off* off*+off* off*+off* off*+off* off*+off* off*+off* off*+over over+over wait+wait', st(at('facility', 'd_fire'), 'facility'));
  t('訪問の BCP の研修: 旗は義務になった後だけ（2024年11月は見張りの中なので未開催・旗は付かない）', st(bcp, 'visit') === 'off off off off off off over over wait', st(bcp, 'visit'));
  const pick = { facility: w1.facility.filter((r) => r.it.code === 'd_fire'), visit: w1.visit.filter((r) => r.it.code === 't_bcp'), day: [] };
  const wf = A.watch({ rowsBySite: pick, followups: [], newcomers: [], today: TD }), f24 = pick.facility.find((r) => r.slots[0].from === '2024-04-01');
  t('その2つの未開催は5回（消火 2024-11・2025-05・2025-11、BCP 2024-11・2025-11）で、旗の回は数に入らない', wf.over === 5 && A.overList(pick).map((x) => x.code + ' ' + x.due).sort().join() === 'd_fire 2024-11-30,d_fire 2025-05-31,d_fire 2025-11-30,t_bcp 2024-11-30,t_bcp 2025-11-30', [wf.over, A.overList(pick)]);
  t('2024年度の消火の訓練は、進みも実施状況も1回分（旗の5月は分母に入らない）', JSON.stringify(A.rowSum(f24.slots)) === '{"all":1,"done":0,"over":1}' && (() => { const r = A.statusRow(f24, { today: TD }); return r.all === 1 && r.held === 0 && r.next === '未開催（期限 11/30）'; })());
  const paper = (o) => A.yearSheet({ fyr: A.fyRange(2024, 4), blocks: [{ title: '見本', rows: o.visit.filter((r) => r.slots[0].from >= '2024-04-01' && r.slots[0].from < '2025-04-01') }], facility: '見本', printedOn: TD });
  t('年度の一覧の紙に（未記録）も時期も出ない（旗の有無で同じ紙）', paper(w1) === paper(w0) && !/未記録|から義務|前からある定め/.test(paper(w1)));

  /* 委員会の回 */
  const C = require(path.join(__dirname, '..', '..', 'cmt-meet-calc.js')), F24 = A.fyRange(2024, 4);
  const meets = [{ id: 'm1', code: 'abuse', status: 'held', date: '2024-08-05', body: {} }];
  const per = (ms) => C.periods('2024-04', 6, F24.to, ms);
  t('opt の無い呼び方は前と同じ（見張りより前は off・旗なし）', JSON.stringify(A.cmtSlots(per([]), [], F24, TD, WF).map((s) => [s.state, s.need, s.pre])) === '[["off",null,null],["off",null,null]]');
  const late = '2020-04-01';   /* 見張りを始める日をずっと前にした時 */
  t('始める月より前の区切りは、見張りの日付が古くても未開催にせず off（同じ材料で始める月が無ければ未開催）', A.cmtSlots(per([]), [], F24, TD, late, { needFrom: '2021-07-01', preBefore: '2025-04-01' }).every((s) => s.state === 'off' && s.need === true) && A.cmtSlots(per([]), [], F24, TD, late, { needFrom: '2021-07-01' }).every((s) => s.state === 'over' && !s.need));
  const pr = A.cmtSlots(per(meets), meets, F24, TD, late, { needFrom: '2021-07-01', preBefore: '2025-04-01' });
  t('始める月より前でも、開いた記録があれば「開いた」', pr[0].state === 'held' && !pr[0].need && pr[1].state === 'off' && pr[1].need === true, pr.map((s) => [s.state, s.need]));
  const sk = [{ id: 'm3', code: 'abuse', status: 'skip', date: '2024-09-30', body: {} }], ps = A.cmtSlots(per(sk), sk, F24, TD, late, { needFrom: '2021-07-01', preBefore: '2025-04-01' });
  t('始める月より前でも、開催していない期間の記録があれば skip（（未記録）にしない）', ps[0].state === 'skip' && !ps[0].need && ps[0].skip === sk[0] && ps[1].state === 'off' && ps[1].need === true, ps.map((s) => [s.state, s.need]));
  const F26 = A.fyRange(2025, 4), fut = A.cmtSlots(C.periods('2025-04', 6, F26.to, []), [{ id: 'm2', code: 'abuse', status: 'plan', date: '2026-02-03', body: {} }], F26, TD, WF, { needFrom: '2021-07-01', preBefore: '2026-04-01' });
  t('始める月が先の時: 期限の来ていない区切りは、予定があっても off で旗なし（見張りの控えに入らない）', fut.length === 2 && fut[0].state === 'off' && fut[0].need === true && fut[1].state === 'off' && !fut[1].need && A.watch({ rowsBySite: { facility: [{ it: at('facility', 'c_abuse'), slots: fut }] }, today: TD }).snap.ses.length === 0, fut.map((s) => [s.state, s.need]));

  /* 一覧 */
  const nl = A.needList([{ it: fireD, slots: A.slotsOf(fireD, F24, [], TD, 'day', WF) }, { it: bcp, slots: y24 }, { it: bcp, slots: slot(bcp, 2025) }]);
  t('（未記録）の一覧は月の順・同じ月は行の並びの順で、未開催の回は入れない', JSON.stringify(nl.map((x) => [x.code, x.type, x.ym, x.due])) === JSON.stringify([['d_fire', 'd', '2024-05', '2024-05-31'], ['d_fire', 'd', '2024-11', '2024-11-30'], ['t_bcp', 't', '2024-11', '2024-11-30']]) && nl[2].label === bcp.label, nl);
}

say('');
say('合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
