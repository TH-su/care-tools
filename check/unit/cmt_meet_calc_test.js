/* 委員会の会議と議事録の純関数（cmt-meet-calc.js）の試験（2026-12-25）。★架空の職員・架空の文だけ */
'use strict';
const C = require('../../cmt-meet-calc.js');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + JSON.stringify(e)); } };
const T = '2026-12-25';
t('周期: 既定・設定が先・崩れた設定は既定', C.cycleOf('abuse', null) === 6 && C.cycleOf('abuse', { months: 3 }) === 3 && C.cycleOf('abuse', { months: 99 }) === 6 && C.cycleOf('fire', null) === 0);
t('始める月: 設定が先・無ければ「当事業所が始めた月」・それも無ければ既定', C.startOf({ start: '2025-04' }, {}) === '2025-04' && C.startOf(null, { siteStartedAt: '2025年10月' }) === '2025-10' && C.startOf(null, {}) === C.START_DEF);
const meets = [{ status: 'held', date: '2026-02-10', body: {} }, { status: 'skip', date: '2025-09-30', body: { from: '2025-04-01', to: '2025-09-30' } }];
const ps = C.periods('2025-04', 6, T, meets);
t('期間: 始める月から周期ごと・今日を含む期間まで', ps.length === 4 && ps[0].from === '2025-04-01' && ps[0].to === '2025-09-30' && ps[3].to === '2027-03-31', ps.map((p) => p.from + p.state));
t('期間の状態: 記録あり未開催・開催・記録なし・今の期間', ps.map((p) => p.state).join() === 'skip,held,none,cur', ps.map((p) => p.state));
t('開催していない期間: 終わった期間だけ（今の期間は数えない）', C.missed(ps).length === 2);
const d1 = C.nextDue(6, '2025-04', T, meets), d0 = C.nextDue(6, '2025-04', T, []), d2 = C.nextDue(6, '2025-04', T, [{ status: 'held', date: '2026-12-01' }, { status: 'plan', date: '2027-05-01' }]);
t('期限: 最後の開催から周期・過ぎていれば over', d1.due === '2026-08-10' && d1.state === 'over' && d1.last === '2026-02-10', d1);
t('期限: 1度も無ければ最初の期間の終わり', d0.due === '2025-09-30' && d0.state === 'over', d0);
t('期限: 先なら ok・次の予定を返す・先の日付の「開催」は数えない', d2.state === 'ok' && d2.plan === '2027-05-01' && C.nextDue(6, '2025-04', T, [{ status: 'held', date: '2027-01-01' }]).last === '', d2);
t('期限: 30日以内は soon', C.nextDue(6, '2025-04', T, [{ status: 'held', date: '2026-07-10' }]).state === 'soon');
t('会議の定めなしは期限を出さない', C.nextDue(0, '2025-04', T, []).state === 'none' && C.periods('2025-04', 0, T, []).length === 0);
const ag = C.agenda({ code: 'infection', date: '2026-12-25', prev: { date: '2026-06-01', body: { carry: '・手洗いの手順\n\n- 備蓄の確かめ' } }, missed: [ps[2]] });
t('議題の案: 未開催の振り返り・前回の確かめ・持ち越し・定番・次回', /開催できなかった期間（2026年4月〜2026年9月）/.test(ag[0]) && /前回（2026年6月1日）/.test(ag[1]) && ag.includes('【前回からの持ち越し】手洗いの手順') && ag.includes('【前回からの持ち越し】備蓄の確かめ') && ag.some((l) => /感染/.test(l)) && /次回/.test(ag[ag.length - 1]), ag);
t('議題の案: 中身（話した事・結論）は作らない＝議題の行だけ', ag.every((l) => typeof l === 'string' && l.length < 120) && !/^\d/.test(ag[0]) && /^1\. /.test(C.agendaText({ code: 'abuse', date: T })));
t('知らない係でも議題の案が出る', C.agenda({ code: 'zzz', date: T }).length >= 2);
const nb = C.normBody({ discuss: 'x'.repeat(9000), evil: 1, attendees: [{ id: 'S1', name: '見本 甲', role: 'chair', tel: '0' }, null, { name: '' }], months: 6, start: '2025-04' });
t('中身をそろえる: 知らない項目を落とす・長さを切る・出席者は id・名前・役だけ', nb.discuss.length === 8000 && !('evil' in nb) && nb.attendees.length === 1 && Object.keys(nb.attendees[0]).sort().join() === 'id,name,role' && nb.months === 6, nb);
t('確かめ: 先の日付の「開催」は断る・出席者なしは断る', /今日まで/.test(C.checkMeet({ status: 'held', date: '2027-01-01', today: T, body: { attendees: [{ id: 'S1', name: '甲' }], discuss: 'a' } })) && /出席者/.test(C.checkMeet({ status: 'held', date: T, today: T, body: { discuss: 'a' } })) && C.checkMeet({ status: 'held', date: T, today: T, body: { attendees: [{ id: 'S1', name: '甲' }], discuss: 'a' } }) === '' && C.checkMeet({ status: 'plan', date: '2027-01-01', today: T, body: {} }) === '');
t('番号: 記録は英小文字と数字の14字・設定は委員会ごとに決まった番号', /^[a-z0-9]{14}$/.test(C.newId()) && C.newId() !== C.newId() && C.cfgId('abuse') === 'cfg0abuse' && /^[a-z0-9]{8,24}$/.test(C.cfgId('bcp')));
t('まとめて作る記録の番号: 係と期間の始まりで決まる（2台が同時に作っても同じ番号）・口の形に合う', C.skipId('abuse', '2024-04-01') === 'sk20240401abuse' && C.skipId('abuse', '2024-04-01') !== C.skipId('abuse', '2024-10-01') && /^[a-z0-9]{8,24}$/.test(C.skipId('Very_Long_Committee_Code_Name_X', '2024-04-01')));
const dup = C.periods('2025-04', 6, T, [{ id: 'a', status: 'skip', date: '2025-09-30' }, { id: 'b', status: 'skip', date: '2025-09-30' }]);
t('同じ期間の未開催の記録が2件あっても、どちらもその期間に束ねる', dup[0].skips.length === 2 && dup[0].state === 'skip');
/* 見本の議事録（保存しない・星つき・出席者は役の名前） */
const sp = C.periods('2024-04', 6, T, []);
const sm = C.sample({ code: 'abuse', label: '虐待防止委員会', period: sp[0], no: 1, counts: { chair: 1, officer: 1, member: 3 }, today: T, months: 6 });
t('見本: 期間の中の平日の日付・出席者は役の名前だけ（実名を持たない）・保存の番号を持たない', sm && sm.date >= sp[0].from && sm.date <= sp[0].to && [1, 2, 3, 4, 5].includes(new Date(sm.date + 'T00:00:00Z').getUTCDay()) && sm.attText === '委員長\n担当者\n委員（3名）' && !sm.body.attendees && sm.id === '' && sm.sample === true);
t('見本: 今日より後の日付になる期間は作らない', C.sample({ code: 'abuse', label: '虐待防止委員会', period: { from: '2099-04-01', to: '2099-09-30' }, no: 1, today: T, months: 6 }) === null);
const shS = C.sheet(sm, { label: '虐待防止委員会', star: true, attText: sm.attText, no: 1 });
t('見本の紙: 題の右肩に星・出席者の欄は役の名前', /<h1>議事録<span class="cms-star">★<\/span><\/h1>/.test(shS) && /委員長<br>担当者<br>委員（3名）/.test(shS));
t('ふつうの議事録の紙には星が付かない', !/cms-star/.test(C.sheet({ status: 'held', date: '2025-01-10', body: { attendees: [{ id: 'a', name: '見本 一郎', role: 'chair' }] } }, { label: 'x' })));
t('見本: 回ごとに議題が入れ替わる・名前に合う中身が無い係は共通の中身', sm.body.agenda !== C.sample({ code: 'abuse', label: '虐待防止委員会', period: sp[1], no: 2, today: T, months: 6 }).body.agenda && /この期間の振り返り/.test(C.sample({ code: 'z', label: 'なにかの係', period: sp[0], no: 1, today: T, months: 6 }).body.agenda));
t('別紙（担当の一覧）: 役ごとの名前・担当の無い係は断り書き', /委員長：見本 一郎/.test(C.rosterSheet([{ label: 'A', rows: [{ role: '委員長', names: ['見本 一郎'] }] }, { label: 'B', rows: [] }], { printedOn: T })) && /担当が決まっていません/.test(C.rosterSheet([{ label: 'B', rows: [] }], {})));
const agS = (code, label) => C.sample({ code, label, period: sp[0], no: 1, today: T, months: 6 }).body.agenda;
t('見本: 既定の委員会は記号で中身を決める（名前の一部で別の委員会の中身にならない）', /業務の困り事/.test(agS('safety', '利用者の安全並びに介護サービスの質の確保及び職員の負担軽減に資する方策を検討するための委員会')) && /この期間の振り返り/.test(agS('disaster', '非常災害対策')) && /この期間の振り返り/.test(agS('hygiene', '衛生推進者の選任')) && /事故・ヒヤリハット/.test(agS('accident', '事故発生防止委員会')) && /業務継続計画/.test(agS('bcp', '業務継続計画（BCP）')) && /身体拘束/.test(agS('xnew', '身体拘束の係')));
t('別紙: 人を数えた日（基準日）を時点として出す', /2025年4月1日 時点の担当です/.test(C.rosterSheet([], { printedOn: T, asOf: '2025-04-01' })));
const stx = C.sampleText({ code: 'abuse', label: '虐待防止委員会', no: 1 });
t('見本の文: 見本の紙と同じ議題・回で入れ替わる', stx.agenda === sm.body.agenda && stx.discuss === sm.body.discuss && C.sampleText({ code: 'abuse', label: '虐待防止委員会', no: 2 }).agenda !== stx.agenda);
/* 割り振り */
const rows = [
  { id: 'S1', name: '見本 甲', position: '管理者', jobTitle: '介護職員', c: [{ code: 'abuse', role: 'chair' }] },
  { id: 'S2', name: '架空 乙', position: '主任', jobTitle: '介護職員', c: [] },
  { id: 'S3', name: '試験 丙', position: '', jobTitle: '看護職員', c: [] },
  { id: 'S4', name: '検証 丁', position: '', jobTitle: '介護職員', c: [], out: true },
  { id: 'S5', name: '例示 戊', position: '', jobTitle: '事務員', c: [] }];
rows.forEach((r) => { r.siteFacility = true; });
const master = [{ code: 'abuse', kind: 'committee', sites: ['facility'] }, { code: 'infection', kind: 'committee', sites: ['facility'] }, { code: 'complaint', kind: 'officer', sites: ['facility'] }];
const as = C.assign(rows, { committees: master, statusOf: (r) => (r.out ? 'retired' : 'active'), listOf: (r) => r.c, maxPerStaff: 20, inSite: () => true });
t('割り振り: 今いる役は動かさない（委員長のいる係に委員長の案を出さない）', !as.some((a) => a.code === 'abuse' && a.role === 'chair'), as);
t('割り振り: 退職した方は選ばない・同じ係に同じ方を2回入れない', !as.some((a) => a.id === 'S4') && as.every((a, i) => as.findIndex((b) => b.code === a.code && b.id === a.id) === i));
t('割り振り: 感染対策には看護の方が入る・担当者だけの係は担当者1人', as.some((a) => a.code === 'infection' && a.id === 'S3') && as.filter((a) => a.code === 'complaint').length === 1 && as.find((a) => a.code === 'complaint').role === 'officer', as);
t('割り振り: 案には理由が付く', as.length > 0 && as.every((a) => typeof a.why === 'string' && a.why));
t('持ち越し: 箇条書きの印と番号だけを外し、数字で始まる文は欠けない', C.agenda({ code: 'abuse', prev: { date: '2026-10-01', body: { carry: '3階の手すりの点検\n2027年度の研修計画\n1. 手順書\n2）備蓄' } } }).filter((l) => /持ち越し/.test(l)).map((l) => l.replace('【前回からの持ち越し】', '')).join('|') === '3階の手すりの点検|2027年度の研修計画|手順書|備蓄');
const rowsL = [{ id: 'L1', name: '休職 辛', position: '管理者', siteFacility: true, c: [{ code: 'abuse', role: 'chair' }], leave: true }, { id: 'L2', name: '在職 壬', position: '主任', siteFacility: true, c: [] }];
t('割り振り: 休職中の委員長がいる係に2人目の委員長を出さない・休職中の方は選ばない', (function () { const r = C.assign(rowsL, { committees: [master[0]], statusOf: (x) => (x.leave ? 'leave' : 'active'), listOf: (x) => x.c, maxPerStaff: 20 }); return !r.some((a) => a.role === 'chair') && !r.some((a) => a.id === 'L1'); })());
/* 紙 */
const evil = '<img src=x onerror=alert(1)>"\'&';
const sh = C.sheet({ status: 'held', date: T, body: { place: evil, agenda: evil, discuss: evil, decide: evil, notify: evil, carry: evil, writer: evil, others: evil, absent: evil, nextDate: '2027-05-01', attendees: [{ id: 'S1', name: evil, role: 'chair' }] } }, { label: evil, alias: evil, facility: evil, printedOn: T, no: 3, roleLabel: () => evil });
t('紙: 値は全部エスケープ（危ない文字が印として入らない）', !/<img/i.test(sh) && sh.includes('&lt;img') && !/onerror=alert\(1\)>/.test(sh.replace(/&lt;img src=x onerror=alert\(1\)&gt;/g, '')), sh.slice(0, 300));
t('紙: 議事録の項目が並ぶ・回数が出る', ['議事録', '開催日', '出席者', '議題', '話し合った事', '決まった事', '次回の予定', '記録した人'].reduce((p, k) => (p < 0 ? p : sh.indexOf(k, p)), 0) > 0 && sh.includes('第3回'));
const sk = C.sheet({ status: 'skip', date: '2025-09-30', body: { from: '2025-04-01', to: '2025-09-30', reason: evil } }, { label: '架空委員会', printedOn: T });
t('未開催の紙: 「この期間は開催していません」と出し、議事録・出席者の欄を出さない', sk.includes('この期間は開催していません') && !sk.includes('出席者') && !sk.includes('話し合った事') && !/<img/i.test(sk));
const pl = C.sheet({ status: 'plan', date: '2027-01-08', body: { agenda: '1. 架空' } }, { label: '架空委員会', printedOn: T });
t('予定の紙: 予定と分かる題・話し合った事は空の欄', /予定|次第/.test(pl) && !sk.includes('第'));
const ls = C.listSheet(ps, { label: evil, printedOn: T });
t('一覧の紙: 期間ごとの状態・エスケープ', ls.includes('未開催（記録あり）') && ls.includes('未開催（記録なし）') && !/<img/i.test(ls));
/* 部品の守り */
const src = fs.readFileSync(path.join(__dirname, '../../cmt-meet.js'), 'utf8'), calc = fs.readFileSync(path.join(__dirname, '../../cmt-meet-calc.js'), 'utf8');
t('端末に残さない・console に出さない・外へ送らない（通信は共通 DB の2つの口だけ）', !/localStorage|sessionStorage|console\.|fetch\(|XMLHttpRequest/.test(src + calc) && (src.match(/\.rpc\(/g) || []).length <= 2 && /cmt_meet_list/.test(src) && /cmt_meet_put/.test(src));
t('未開催をまとめて作る時は skip だけを書く（開催した記録を自動で作らない）', (function () { const m = src.match(/async function skipAll[\s\S]*?\n  }\n/); return !!m && /status: 'skip'/.test(m[0]) && !/status: 'held'/.test(m[0]) && !/discuss|decide|attendees/.test(m[0]); })());
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
