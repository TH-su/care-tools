/* 使い方の頁の「iPad の実機で確かめる表」（help.html の #kclock-check）と、それだけを刷る部品（help-sheet.js）の試験（2026-12-31 本人指示）
   実行: node check/unit/help_sheet_test.js
   守りたいこと: 頼まれた項目が全部ある・結果とメモの欄がどの行にもある・番号が抜けない／表に書いた画面の文が打刻の画面の文と同じ／
                番号の決まり・氏名・電話を書かない／ボタンを押した時だけこの表だけを刷る・施設情報を待つ・端末に残さない・部品が無ければボタンを出さない */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..'), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } };
const H = read('help.html'), J = read('help-sheet.js'), CLK = read('kintai-clock.js');
const i = H.indexOf('id="kclock-check"'), S = H.slice(i, H.indexOf('</table>', i)), txt = S.replace(/<[^>]+>/g, '');
const rows = [...S.matchAll(/<tr><td class="kcs-n">(\d+)<\/td>([\s\S]*?)<\/tr>/g)];

t('打刻の節の「くわしい使い方」の中にある', i > H.indexOf('id="sec-kintai-clock"') && i < H.indexOf('id="sec-kintai-self"') && H.lastIndexOf('<details', i) > H.lastIndexOf('</details>', i));
t('まとまりが5つ（取り消しの帯・案内・5分・押し間違い・固定）', ['取り消しの帯', '番号が合わない時の案内', '5分で画面が消える', '下へ送った時の押し間違い', '画面を打刻のまま固定する'].every((g) => S.includes('scope="colgroup">' + g + '</th>')) && (S.match(/class="kcs-g"/g) || []).length === 5);
t('番号は1から順に抜けず、どの行にも結果とメモの空欄がある', rows.length >= 15 && rows.every((r, k) => +r[1] === k + 1 && /<td class="kcs-r"><\/td><td class="kcs-m"><\/td>$/.test(r[2])), rows.length);
t('書く欄: 日・置き場所・版・確かめた人', ['確かめた日：', '置き場所：', 'iPadOS の版：', '確かめた人：'].every((x) => txt.includes(x)));
for (const m of ['いまの打刻を取り消す', 'この打刻を取り消します。本人のパスコードを入れてください', '取り消しは事務所に頼んでください。', '通信できないため、取り消せたか確かめられませんでした。', '事務所でパスコードをはじめの物へ戻せます', 'パスコードが違います。もう一度入れてください（あと ', 'を取り消しました'])
  t('表の文が打刻の画面の文と同じ: ' + m, txt.includes(m) && CLK.includes(m));
t('秒と分が打刻の画面の決まりと同じ（帯は1分・消えるのは5分・違えるのは3回）', /UNDO_MS = 60000/.test(CLK) && /REST_MS = 5 \* 60000/.test(CLK) && /PASS_TRIES = 3/.test(CLK));
t('番号の決まり・電話・メールを書かない', !/誕生日|月日|\d{2,4}-\d{2,4}-\d{3,4}|@/.test(txt));

const run = (o) => {
  const st = { def: null, printed: [], gate: null, click: null }, b = { hidden: true, addEventListener: (n, f) => { st.click = f; } }, m = { textContent: '' };
  const P = { define: (n, s) => { st.def = Object.assign({ n }, s); }, facGate: (go, ng) => { st.gate = [go, ng]; }, print: (n) => st.printed.push([n, st.def.when()]) };
  vm.runInNewContext(J, { window: o.noP ? {} : { SUPrint: P }, document: { getElementById: (id) => ({ 'kclock-check-print': b, 'kclock-check-msg': m, 'kclock-check': {} })[id] || null } });
  return { st, b, m };
};
{
  const r = run({});
  t('刷るのはこの表だけ・A4 の縦・頁の普通の印刷では動かない', r.st.def.root === '#kclock-check' && r.st.def.paper === 'A4 portrait' && r.st.def.when() === false && r.b.hidden === false);
  r.st.click(); const before = r.st.printed.length; r.st.gate[0]();
  t('押すと施設情報を待ってから刷り、終わったら印を戻す', before === 0 && JSON.stringify(r.st.printed) === '[["kclock-check",true]]' && (r.st.def.after(), r.st.def.when() === false));
  r.st.click(); r.st.gate[1]('施設情報が読めません');
  t('施設情報が読めない時は知らせを出して刷らない', r.st.printed.length === 1 && r.m.textContent === '施設情報が読めません');
  t('印刷の部品が無ければボタンを出さない・例外を出さない', run({ noP: true }).b.hidden === true);
}
t('端末に残さない・通信しない', !/localStorage|sessionStorage|fetch\(|innerHTML|console\./.test(J));
t('頁は印刷の部品の後に読む・公開の許可にある', H.indexOf('<script src="su-print.js') > 0 && H.indexOf('<script src="su-print.js') < H.indexOf('<script src="help-sheet.js') && read('.gitignore').split('\n').includes('!/help-sheet.js'));
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
