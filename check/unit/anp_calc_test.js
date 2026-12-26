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

say('');
say('合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
