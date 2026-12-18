/* 服薬情報提供書（トレーシングレポート）の純関数（med-trace-calc.js・2026-12-19 本人指示）の試験
   実行: node check/unit/med_trace_calc_test.js
   守ること: 見えた変化の6語は下書きで選ばない（見守りの印は「気になる」だけ）・施設の見立てと提案は空・見る点は別の行。
     一覧と月の表は形が1つでも違えば null。ファイル名に氏名・番号を入れない。空の欄は手で書ける罫を刷る。6語は見守りの表と同じ並び。
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const T = require(path.join(ROOT, 'med-trace-calc.js'));
const TABLE = require(path.join(ROOT, 'med-watch-table.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 400) : '')); } }
const measure = (s, size) => Array.from(String(s)).length * size;   /* 1字＝字の大きさの幅（全角を想定した架空の測り方） */

const ROW = {
  id: 11, rid: 'mt-a', name: '見本 花子', room: '201', active: true, on: '2026-12-10',
  changes: { add: ['見本錠A 5mg 1錠 朝食後'], del: ['見本錠Z'], chg: [{ from: '見本錠B 1錠', to: '見本錠B 2錠' }] },
  kinds: ['add', 'del', 'chg'], points: ['転倒', 'ふらつき'],
  d3: 'concern', d3At: '2026-12-12T01:00:00+00:00', d3Ack: null, d7: 'ok', d7At: '2026-12-16T01:00:00+00:00', d7Ack: null,
  reports: [{ id: 5, to: 'doctor', sent: '2026-12-13', by: '薬剤師' }]
};
const ANS = { ok: true, ver: 1, today: '2026-12-19', can_decide: true, rows: [ROW, Object.assign({}, ROW, { id: 12, d3: 'ok', d7: null, reports: [] })] };

say('一覧');
const L = T.listRows(ANS);
t('「気になる」の無い行は出さない', L && L.rows.length === 1 && L.rows[0].id === 11);
t('can_decide と今日を写す', L.canDecide === true && L.today === '2026-12-19');
t('★見る点は決まった並び（ふらつき・転倒）', JSON.stringify(L.rows[0].points) === JSON.stringify(['ふらつき', '転倒']));
t('印の日は日本時間の日付', L.rows[0].marks.length === 1 && L.rows[0].marks[0].day === 3 && L.rows[0].marks[0].at === '2026-12-12');
t('日をまたぐ時刻も日本時間で数える', T.jstDate('2026-12-12T16:30:00+00:00') === '2026-12-13' && T.jstDate('x') === '' && T.jstDate(null) === '');
t('出した記録を写す', L.rows[0].reports.length === 1 && L.rows[0].reports[0].to === 'doctor');
t('★形が違えば null（ver・ok・行の番号・記録の相手）', T.listRows(Object.assign({}, ANS, { ver: 2 })) === null && T.listRows(Object.assign({}, ANS, { ok: false })) === null &&
  T.listRows(Object.assign({}, ANS, { rows: [Object.assign({}, ROW, { id: '11' })] })) === null &&
  T.listRows(Object.assign({}, ANS, { rows: [Object.assign({}, ROW, { reports: [{ id: 1, to: 'hospital', sent: '2026-12-13', by: '薬剤師' }] })] })) === null &&
  T.listRows(null) === null);
t('変えた薬の行', JSON.stringify(T.changeLines(ROW.changes)) === JSON.stringify(['追加：見本錠A 5mg 1錠 朝食後', '中止：見本錠Z', '変更：見本錠B 1錠 → 見本錠B 2錠']));
t('崩れた変更は空', T.changeLines(null).length === 0 && T.changeLines({ add: [1, ' ', null], chg: ['x'] }).length === 0);
t('見守りの印の文', T.marksText(L.rows[0]) === '3日目（12/12）に「気になる」');

say('下書き');
const fac = { name: '見本の家', tel: '000-0000-0000' };
const D = T.draftOf(L.rows[0], { hospital: '見本医院', doctor: '見本 一郎', pharmacy: '見本薬局' }, { today: '2026-12-19', fac, to: 'doctor' });
t('★見えた変化の6語は選ばない（印は「気になる」だけ）', Array.isArray(D.words) && D.words.length === 0);
t('★施設の見立て・提案・様子は空', D.view === '' && D.proposal === '' && D.note === '');
t('★見る点は別に持つ（見えた変化に混ぜない）', JSON.stringify(D.points) === JSON.stringify(['ふらつき', '転倒']));
t('変えた薬・変えた日・作った日・印の文を入れる', D.changes.split('\n').length === 3 && D.on === '2026-12-10' && D.made === '2026-12-19' && /3日目/.test(D.marks));
t('主治医の名前の候補は医療機関と先生', D.toName === '見本医院　見本 一郎先生' && T.toNameOf('doctor', { doctor: '見本先生' }) === '見本先生');
t('薬局の名前の候補', T.toNameOf('pharmacy', { pharmacy: '見本薬局' }) === '見本薬局' && T.toNameOf('pharmacy', null) === '');
t('相手が分からない時は主治医', T.draftOf(L.rows[0], null, { to: 'x' }).to === 'doctor' && T.draftOf(L.rows[0], null, {}).toName === '');

say('確かめ');
t('★選んでいない・様子も無いと止める', T.check(Object.assign({}, D, { by: '薬剤師' })).some((m) => /見えた変化/.test(m)));
t('様子だけでもよい', T.check(Object.assign({}, D, { by: '看護職', note: '朝に足元がふらついた' })).length === 0);
t('6語の1つでもよい', T.check(Object.assign({}, D, { by: '薬剤師', words: ['眠気'] })).length === 0);
t('職種・相手・氏名・日を確かめる', T.check(Object.assign({}, D, { words: ['眠気'], by: '医師', toName: ' ', name: '', made: '' })).length === 4);
t('6語にない語は数えない', T.check(Object.assign({}, D, { by: '薬剤師', words: ['頭痛'] })).some((m) => /見えた変化/.test(m)));
t('長すぎる欄を止める', T.check(Object.assign({}, D, { by: '薬剤師', words: ['眠気'], view: 'あ'.repeat(T.MAX.view + 1) })).some((m) => /施設の見立て/.test(m)));
t('★6語は見守りの表の6語と同じ並び', JSON.stringify(T.WORDS) === JSON.stringify(TABLE.POINTS));

say('ファイル名');
t('★氏名・番号を入れない', T.fileName(D) === 'tracing-report_20261219_doctor.pdf' && !/見本|mt-|201/.test(T.fileName(D)));
t('崩れた日・相手でも決まった形', T.fileName({ made: 'x', to: 'y' }) === 'tracing-report_nodate_doctor.pdf' && T.fileName(Object.assign({}, D, { to: 'pharmacy' })) === 'tracing-report_20261219_pharmacy.pdf');

say('紙の割り付け');
const lay = T.layout(Object.assign({}, D, { by: '薬剤師', words: ['眠気'] }), measure);
const texts = lay.pages.flat().filter((o) => o.t === 'text').map((o) => o.text);
const all = texts.join('\n');
t('A4 縦の大きさ', lay.w === 1240 && lay.h === 1754 && lay.pages.length >= 1);
t('表題・宛先（御侍史）・氏名・作成日', /服薬情報提供書（トレーシングレポート）/.test(all) && /見本医院　見本 一郎先生　御侍史/.test(all) && /見本 花子　様/.test(all) && /2026年12月19日/.test(all));
t('節の順（報告の理由→変えた薬→見守り→見立て→提案→ご回答欄）', ['1. 報告の理由', '2. 変えた薬', '3. 見守りで気づいた変化', '4. 施設の見立て', '5. 提案', 'ご回答欄']
  .map((h) => texts.findIndex((x) => x.indexOf(h) === 0)).every((i, k, a) => i >= 0 && (k === 0 || i > a[k - 1])));
t('★選んだ語だけ■・ほかは□', /■ 眠気/.test(all) && /□ ふらつき/.test(all) && !/■ ふらつき/.test(all));
t('見る点は別の行', /見守りで見た点：ふらつき・転倒/.test(all));
t('★空の見立て・提案は罫を刷る（文を足さない）', lay.pages.flat().filter((o) => o.t === 'line').length >= 3 + 3 + 3 + 2);
t('ふつうの下書き（見えた変化と様子を少し書いた）は1枚に収まる', T.layout(Object.assign({}, D, { by: '看護職', words: ['眠気', 'ふらつき'], note: '日中うとうとする様子が続いた。歩く時に壁に手をつく場面があった。' }), measure).pages.length === 1);
t('処方の判断は先生へ（末尾の1文）', /処方のご判断は先生にお願いいたします/.test(all));
t('書いた人の職種と施設', /記入者の職種：薬剤師/.test(all) && /見本の家/.test(all) && /TEL 000-0000-0000/.test(all));
t('薬局あては御中', T.layout(Object.assign({}, D, { to: 'pharmacy', toName: '見本薬局' }), measure).pages.flat().some((o) => o.text === '見本薬局　御中'));
const inside = lay.pages.flat().filter((o) => o.t === 'text' && o.al === 'l').every((o) => o.x + measure(o.text, o.s) <= 1240 - 110 + 1);
t('左寄せの文は右の余白に掛からない', inside);
const long = T.layout(Object.assign({}, D, { by: '薬剤師', words: ['眠気'], view: 'あ'.repeat(1200), proposal: 'い'.repeat(1200), note: 'う'.repeat(800) }), measure);
t('★長い文は次の紙へ続き、どのページも下の余白の上に収まる', long.pages.length >= 2 &&
  long.pages.every((p) => p.filter((o) => o.t === 'text' && !/^\d+ \/ \d+$/.test(o.text)).every((o) => o.y <= 1754 - 100)));
t('続きの紙に氏名とページ番号', long.pages[1].some((o) => /服薬情報提供書（続き）　見本 花子　様/.test(o.text)) && long.pages[1].some((o) => o.text === '2 / ' + long.pages.length));
t('文の中の改行はそのまま行を分ける', T.wrap('あ\nい', 1000, 10, measure).length === 2 && T.wrap('', 100, 10, measure).length === 1);

/* 反証レビュー（2026-12-19）: 改行の多い欄が紙の下からはみ出す・見出しだけが紙の下に残る */
let over = 0, orphan = 0;
for (let n = 1; n < 70; n++) for (const k of ['changes', 'note', 'view', 'proposal']) {
  const lay2 = T.layout(Object.assign({}, D, { by: '薬剤師', words: ['眠気'], [k]: 'x\n'.repeat(n) }), measure);
  for (const pg of lay2.pages) {
    const c = pg.filter((o) => (o.t === 'text' && !/^\d+ \/ \d+$/.test(o.text)) || o.t === 'line');
    const last = c[c.length - 1];
    if (last && last.t === 'text' && /^\d\. |^様子$|^ご回答欄/.test(last.text)) orphan++;
    if (Math.max(...c.map((o) => (o.t === 'text' ? o.y : o.y2))) > 1754 - 100) over++;
  }
}
t('★改行の多い欄（1〜69行）も紙の下からはみ出さない', over === 0, over);
t('★見出し・様子の札だけが紙の下に残らない', orphan === 0, orphan);
const wide = T.layout(Object.assign({}, D, { by: '薬剤師', words: ['眠気'], toName: 'あ'.repeat(40), fac: { name: 'い'.repeat(28), tel: '000-0000-0000' } }), measure).pages[0];
const toTexts = wide.filter((o) => o.t === 'text' && o.al === 'l' && o.y < 260 && o.s === 27);
const footTexts = wide.filter((o) => o.t === 'text' && o.al === 'r' && o.y < 260 && o.y > 100);
const leftEnd = Math.max(...toTexts.map((o) => o.x + measure(o.text, o.s)));
const rightStart = Math.min(...footTexts.map((o) => o.x - measure(o.text, o.s)));
t('★長い宛名と長い施設名が右上の欄と重ならない', toTexts.length > 0 && leftEnd < rightStart, { leftEnd, rightStart });

say('月ごとの表');
const MON = { ok: true, ver: 1, today: '2026-12-19', months: [{ ym: '2026-12', concern: 4, sent: 3, doctor: 2, pharmacy: 1, covered: 3 }, { ym: '2026-11', concern: 0, sent: 1, doctor: 1, pharmacy: 0, covered: 0 }] };
const R = T.monthRows(MON);
t('月の名前と数・割合', R && R[0].label === '2026年12月' && R[0].rate === '3/4（75%）' && R[1].rate === '—' && R[1].sent === 1);
t('★形が違えば null（負の数・小数・月の形）', T.monthRows(Object.assign({}, MON, { months: [{ ym: '2026-13', concern: 0, sent: 0, doctor: 0, pharmacy: 0, covered: 0 }] })) === null &&
  T.monthRows(Object.assign({}, MON, { months: [{ ym: '2026-12', concern: -1, sent: 0, doctor: 0, pharmacy: 0, covered: 0 }] })) === null &&
  T.monthRows(Object.assign({}, MON, { months: [{ ym: '2026-12', concern: 1.5, sent: 0, doctor: 0, pharmacy: 0, covered: 0 }] })) === null &&
  T.monthRows(Object.assign({}, MON, { ver: 2 })) === null);

say('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
