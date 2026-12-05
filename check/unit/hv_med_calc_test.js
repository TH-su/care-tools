/* 受診の結果の薬の変更を入居者マスタへ「反映の候補」として渡す流れ（hv-med-calc.js・2026-12-05 本人指示）の試験
   実行: node check/unit/hv_med_calc_test.js
   架空データのみ（薬は「見本」の架空の名前・番号は架空）。
   守りたいこと:
     1. 渡すのは【受診前】【受診後】の2つの塊だけ。欄が無い・空・同じなら渡さない
     2. 直し案は今の定期薬から作る。中止・変更は今の定期薬に同じ文の行がある時だけ直し、無ければ ⚠ で人に回す（推測しない）
     3. 増えた行は末尾に足す。同じ行が既にあれば足さない。同じ名前の行があれば ⚠
     4. 記録の行は送る時の今の定期薬と直し案の違いだけ（人が直した所も含む）。扱いの語は 変える・足す・中止
     5. 印は受診ごとに1つ。受診日が無ければ渡した日（日本時間）。番号の形が違えば作らない */
'use strict';
const path = require('path');
const H = require(path.join(__dirname, '..', '..', 'hv-med-calc.js'));
const Y = require(path.join(__dirname, '..', '..', 'yakujo-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const A = '見本A錠5mg 1錠 朝食後', B2 = '見本B錠10mg 2錠 朝夕食後', B1 = '見本B錠10mg 1錠 朝食後', C = '見本C錠 1錠 夕食後', D = '見本Dカプセル 1カプセル 就寝前';
const body = (before, after) => '【受診前】\n' + before.join('\n') + '\n\n【12/1 受診後】\n' + after.join('\n') + '\n\n所見: 架空の所見';

console.log('■ 1. 受診連絡が渡す形');
let h = H.handoff(body([A, B2, D], [A, B1, C]));
t('受診前・受診後の塊を取り出す', h.ok && h.before === [A, B2, D].join('\n') && h.after === [A, B1, C].join('\n'), h);
t('増えた・無くなった行の数', h.ok && h.added.length === 2 && h.removed.length === 2, h);
t('欄が無ければ渡さない（理由は職員の言葉）', !H.handoff('所見だけ').ok && /今の定期薬で書き始める/.test(H.handoff('所見だけ').why));
t('前後が同じなら渡さない', !H.handoff(body([A, B2], [B2, A])).ok && /同じ/.test(H.handoff(body([A, B2], [B2, A])).why));
t('両方とも空なら渡さない', !H.handoff('【受診前】\n\n【受診後】\n').ok);
t('行の前後の空白は落とす', H.handoff(body(['  ' + A + '　', B2], [A, B1])).before === [A, B2].join('\n'));
t('塊は最初の空行まで（その下の所見は薬として渡さない）', H.handoff(body([A, B2], [A, B1])).after === [A, B1].join('\n'));
t('見出しのすぐ下の空行は飛ばす', H.handoff('【受診前】\n\n' + A + '\n\n【受診後】\n\n' + B1).before === A && H.handoff('【受診前】\n\n' + A + '\n\n【受診後】\n\n' + B1).after === B1);
const big = Array.from({ length: 300 }, (_, i) => '見本' + i + '錠 1錠 朝食後 ' + 'x'.repeat(10));
t('5000字を超えたら渡さない', !H.handoff(body(big, [A])).ok);
t('受診前が空（定期薬なし）でも増えた薬は渡せる', H.handoff(body([], [C])).ok && H.handoff(body([], [C])).before === '（定期薬の記載なし）');

console.log('■ 2. 直し案（変える・中止）');
let p = H.plan([A, B2, D].join('\n'), [A, B2, D].join('\n'), [A, B1, C].join('\n'));
t('量の変更は同じ行を置き換える', p.after.split('\n')[1] === B1, p.after);
t('受診後に無い行は中止（消す）', p.after.split('\n').indexOf(D) < 0, p.after);
t('増えた行は末尾に足す', p.after.split('\n').slice(-1)[0] === C, p.after);
t('扱いの組み（変える1・中止1・足す1）', p.rows.filter(r => r.kind === 'change').length === 1 && p.rows.filter(r => r.kind === 'stop').length === 1 && p.rows.filter(r => r.kind === 'add').length === 1, p.rows);
t('今の定期薬と受診前が同じなら ⚠ なし', p.warn.length === 0 && p.changed === true, p.warn);
p = H.plan(['見本A錠5mg  1錠 朝食後', B2].join('\n'), [A, B2].join('\n'), [B2].join('\n'));
t('空白の数・全角半角の違いは同じ行とみなす', p.rows[0].state === 'ok' && p.after === B2, p);

console.log('■ 3. 推測しない（今の定期薬に無い行）');
p = H.plan([A, B1].join('\n'), [A, B2].join('\n'), [A, '見本B錠10mg 1錠 夕食後'].join('\n'));
t('変える前の行が今の定期薬に無ければ直さない（missing）', p.rows[0].state === 'missing' && p.after === [A, B1].join('\n'), p);
t('受診前と今の定期薬が違う ⚠ と、見つからない行の ⚠', p.warn.length === 2, p.warn);
p = H.plan(A, [A, D].join('\n'), A);
t('中止の行が今の定期薬に無ければ missing（何も消さない）', p.rows[0].kind === 'stop' && p.rows[0].state === 'missing' && p.after === A && p.changed === false, p);

console.log('■ 4. 足す時の二重');
p = H.plan([A, C].join('\n'), A, [A, C].join('\n'));
t('同じ行が既にあれば足さない（already）', p.rows[0].state === 'already' && p.after === [A, C].join('\n') && p.changed === false, p);
p = H.plan([A, '見本C錠 2錠 朝食後'].join('\n'), A, [A, C].join('\n'));
t('同じ名前の行があれば足して ⚠', p.rows[0].state === 'ok' && /同じ名前/.test(p.rows[0].note) && p.warn.some(w => /2行/.test(w)), p);
p = H.plan([A, B2, B1].join('\n'), [A, B2].join('\n'), [A, B1].join('\n'));
t('変えた後の行が既にあれば前の行だけ消す', p.after === [A, B1].join('\n') && p.rows[0].state === 'ok', p);

console.log('■ 5. 記録の行（送る時の違いだけ）');
let doc = H.docRows([A, B2, D].join('\n'), [A, B1, C].join('\n'));
t('変える・中止・足すの3行', doc.split('\n').length === 3 && /^変える｜見本B錠10mg 2錠 朝夕食後｜見本B錠10mg 1錠 朝食後$/m.test(doc) && /^中止｜見本Dカプセル/m.test(doc) && /^足す｜（受診の結果）｜見本C錠/m.test(doc), doc);
const cnt = Y.logCount(doc);
t('反映記録の数え方（yakujo-calc の logCount）と合う', cnt.change === 1 && cnt.stop === 1 && cnt.add === 1, cnt);
t('人が直した所も記録に入る', /見本E錠/.test(H.docRows(A, [A, '見本E錠 1錠 昼食後'].join('\n'))));
t('違いが無ければ空（反映しない）', H.docRows([A, B2].join('\n'), [B2, A].join('\n')) === '');
t('区切りの文字（｜）は行の中から消す', H.docRows('', '見本F錠｜1錠').indexOf('見本F錠 1錠') > 0);
const many = Array.from({ length: 400 }, (_, i) => '見本' + i + '錠 1錠 朝食後 ' + 'y'.repeat(20));
const longDoc = H.docRows('', many.join('\n'));
t('8000字までに切り、残りの行数を書く', longDoc.length <= 8000 && /…（以下 \d+ 行）$/.test(longDoc), longDoc.length);

console.log('■ 6. 印と記録の本文');
const row = { resident_id: '20', visit_id: 'AAAAAAAA-0000-4000-8000-000000000001', visit_date: '2026-12-01', hospital_name: '見本医院', handed_at: '2026-12-02T01:00:00Z' };
const s1 = H.srcOf(row);
t('印の形 S|番号|受診日|指紋8桁', /^S\|20\|2026-12-01\|[0-9a-f]{8}$/.test(s1.key), s1);
t('同じ受診なら同じ印（番号の大文字小文字を見ない）', H.srcOf(Object.assign({}, row, { visit_id: row.visit_id.toLowerCase() })).key === s1.key);
t('別の受診なら別の印', H.srcOf(Object.assign({}, row, { visit_id: 'AAAAAAAA-0000-4000-8000-000000000002' })).key !== s1.key);
t('受診日が無ければ渡した日（日本時間）', H.srcOf(Object.assign({}, row, { visit_date: null, handed_at: '2026-12-02T16:30:00Z' })).date === '2026-12-03');
t('番号の形が違えば作らない', H.srcOf(Object.assign({}, row, { resident_id: '20|x' })) === null && H.srcOf(Object.assign({}, row, { visit_id: '' })) === null);
t('記録の本文に受診日と病院（氏名・薬は入れない）', H.srcText(row) === '受診の結果・受診日 2026-12-01・見本医院・受診連絡から渡した薬の変更');
t('印の形は受け口の決まり（S|番号|日付|8桁）', /^S\|[0-9A-Za-z_-]{1,40}\|\d{4}-\d{2}-\d{2}\|[0-9a-f]{8}$/.test(s1.key));

console.log('■ 8. 反証レビューの場面（2026-12-05）');
const G = '【般】見本ファモ錠10mg 1錠 朝食後';
let g = H.handoff(body([A, B2], [A, G, B2]));
t('行の頭の【般】は見出しにしない（足した薬が渡り、続く薬を中止にしない）', g.ok && g.added.length === 1 && g.added[0] === G && g.removed.length === 0, g);
g = H.handoff(body([A, G, B2], [A, G, B1]));
t('受診前・受診後の両方に【般】の行があっても、その下の変更が渡る', g.ok && g.removed[0] === B2 && g.added[0] === B1, g);
g = H.handoff('【受診前】\n' + A + '\n' + B2 + '\n' + C + '\n\n【受診後】\n' + A + '\n\n' + B2 + '\n' + C + '\n' + D + '\n\n所見: 架空');
t('受診後の途中の空行の下の薬を中止にしない（空行の下は渡さない＝増やす側に倒さない・反証レビュー2回目で仕様を変えた）', !g.ok || (g.removed.length === 0 && g.added.indexOf(D) < 0), g);
g = H.handoff('【受診前】\n' + A + '\n\n【12/1 受診後】\n' + A + '\n\n血液検査：HbA1c 6.8%。月末に再診。\n\n残薬10錠あり、次回まで使い切る');
t('空行の後の所見（液・錠などの字を含む）を足す薬として渡さない', !g.ok && /同じ/.test(g.why), g);
g = H.handoff('【受診前】\n' + A + '\n【12/1 受診後】\n' + A + '\n【所見】血圧安定。次回1か月後');
t('同じ行に文が続く見出し（【所見】…）で塊を終える', !g.ok && /同じ/.test(g.why), g);
g = H.handoff('【受診前】' + A + '\n【受診後】' + A + '\n' + C);
t('見出しと同じ行に書いた薬も塊に入る', g.ok && g.added.length === 1 && g.added[0] === C && g.removed.length === 0, g);
// 反証レビュー3回目: 【臨時】【劇】など薬の印で始まる行で塊を切らない・見出しの同じ行のひとことを薬にしない・受診後が空なら全部の中止にしない
g = H.handoff('【受診前】\n' + A + '\n' + C + '\n\n【12/5 受診後】\n' + A + '\n【臨時】' + D + '\n' + C);
t('【臨時】で始まる薬の行で塊を切らず、続く薬を中止にしない', g.ok && g.removed.length === 0 && g.added.length === 1 && g.added[0] === '【臨時】' + D, g);
g = H.handoff('【受診前】\n' + A + '\n' + C + '\n\n【受診後】\n【劇】' + D + '\n' + A + '\n' + C);
t('受診後の先頭が【劇】の薬の行でも全部を中止にしない', g.ok && g.removed.length === 0 && g.added.length === 1, g);
g = H.handoff('【受診前】\n' + A + '\n\n【受診後】\n【内服】\n' + A + '\n' + C);
t('【…】だけの行（欄でない名前）は読み飛ばし、塊を切らない', g.ok && g.removed.length === 0 && g.added.length === 1 && g.added[0] === C, g);
g = H.handoff('【受診前】\n' + A + '\n' + C + '\n\n【受診後】Do処方');
t('見出しの同じ行の「Do処方」は薬にせず、全部の中止としても渡さない', !g.ok && /薬の行がありません/.test(g.why), g);
g = H.handoff('【受診前】\n' + A + '\n\n【受診後】（下記のとおり）\n' + A + '\n' + C);
t('見出しの同じ行の（下記のとおり）は薬として足さない', g.ok && g.added.length === 1 && g.added[0] === C, g);
g = H.handoff('【受診前】\n' + A + '\n\n【受診後】\n（定期薬の記載なし）');
t('全部やめる時は（定期薬の記載なし）と書けば中止として渡る', g.ok && g.removed.length === 1 && g.removed[0] === A, g);
// 反証レビュー4回目: 受診後が「Do 28日分」「前回と同じ」だけでも全部の中止にしない・欄の名前を含む薬の印で塊を切らない・説明の【…】行を薬にしない
const PRE = '【受診前】\n' + A + '\n' + C + '\n\n';
g = H.handoff(PRE + '【12/5 受診後】Do 28日分');
t('見出しの同じ行の「Do 28日分」で全部の中止として渡さない', !g.ok, g);
g = H.handoff(PRE + '【12/5 受診後】変更なし（次回1月10日）');
t('見出しの同じ行の「変更なし（次回…）」で全部の中止として渡さない', !g.ok, g);
g = H.handoff(PRE + '【12/5 受診後】\n前回と同じ 14日分');
t('受診後が「前回と同じ 14日分」の1行だけなら全部の中止として渡さない', !g.ok && /すべて中止/.test(g.why), g);
g = H.handoff('【受診前】\n' + A + '\n' + C + '\n\n【受診後】\n' + A + '\n【処置薬】見本E軟膏0.1% 適量\n' + C);
t('【処置薬】（欄の名前を含む薬の印）で塊を切らない', g.ok && g.removed.length === 0 && g.added.length === 1 && /見本E軟膏/.test(g.added[0]), g);
g = H.handoff('【受診前】\n' + A + '\n' + C + '\n\n【受診後】\n' + A + '\n【医師指示で減量】\n' + C);
t('【医師指示で減量】だけの行で塊を切らず、薬にもしない', !g.ok && /同じ/.test(g.why), g);
g = H.handoff('【受診前】\n' + A + '\n\n【受診後】\n' + A + '\n' + C + '\n【今後】様子観察、2週間後に再診\n【処方】28日分');
t('説明の【今後】【処方】の行は足す薬にしない', g.ok && g.added.length === 1 && g.added[0] === C, g);
g = H.handoff('【受診前】\n' + A + '\n\n【受診後】\n' + B1);
t('1剤から別の1剤への切り替え（剤形の語がある）は渡る', g.ok && g.removed[0] === A && g.added[0] === B1, g);
g = H.handoff('【受診前】\n' + A + '\n' + B2 + '\n\n【受診後】\n' + A + '\n\n架空の説明の文\n' + B2);
t('読み取りで外れた行でも、受診後の欄に同じ文が残っていれば中止にしない', !g.ok || g.removed.indexOf(B2) < 0, g);
g = H.handoff('【受診前】\n' + A + '\n\n【受診後】\n' + A + '\n\n架空の説明の文\n' + C);
t('説明の文の下の行は渡さない（薬らしくない行で読み終える）', !g.ok && /同じ/.test(g.why), g);
const r1 = { resident_id: '20', visit_id: 'AAAAAAAA-0000-4000-8000-000000000001', visit_date: '2026-12-01', med_before: A, med_after: B1 };
t('渡し直した内容が違えば印も違う（前の内容の反映済みと取り違えない）', H.srcOf(r1).key !== H.srcOf(Object.assign({}, r1, { med_after: C })).key && H.srcOf(r1).key === H.srcOf(Object.assign({}, r1)).key);
p = H.plan(A, '（定期薬の記載なし）', C);
t('受診前が「記載なし」で今の定期薬に薬がある時は ⚠', p.warn.some(w => /記載なし/.test(w)), p.warn);

console.log('■ 7. 画面に頼らない');
const src = require('fs').readFileSync(path.join(__dirname, '..', '..', 'hv-med-calc.js'), 'utf8');
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
t('端末への保存・通信に触れない（説明の文を除いて）', !/localStorage|sessionStorage|fetch\(|XMLHttpRequest|document\./.test(code));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
