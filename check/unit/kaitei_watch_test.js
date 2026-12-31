/* 介護報酬の改定の備え（check/kaitei/kaitei-r9.md）と、毎月の読み直しの手順書（check/routine/monthly-kaitei-watch.md）の見張り。
 * 確かめること:
 *   A 文書と手順書が公開の許可リストにあり、決まりの索引（routine.md・CLAUDE.md）に書いてある
 *   B 表: 資料ごとに一次資料の住所と確かめた日がある・1-1〜1-3b のどの行も資料の記号を根拠に持つ・未定の表と切り替わる日の表がある
 *   C 手順書: 値を入れない・一次資料だけ・読めなかった月を「変更なし」と書かない・取り込みはしない が書いてある
 * 文の中身（何が決まったか・資料と合っているか）は機械では確かめられない（人と反証レビューが見る）。値をアプリに入れていない事は、PR の差分で見る。実行: node check/unit/kaitei_watch_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let ok = 0, ng = 0;
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

const DOC = read('check/kaitei/kaitei-r9.md');
const RT = read('check/routine/monthly-kaitei-watch.md');
const gi = read('.gitignore').split('\n');

console.log('\n— A. 置き場 —');
t('文書・手順書が公開の許可リストにある', ['!/check/kaitei', '/check/kaitei/*', '!/check/kaitei/kaitei-r9.md', '!/check/routine/monthly-kaitei-watch.md'].every((x) => gi.includes(x)));
t('決まりの索引（routine.md）と CLAUDE.md に書いてある', /monthly-kaitei-watch/.test(read('.claude/rules/routine.md')) && /monthly-kaitei-watch/.test(read('CLAUDE.md')));
t('文書が手順書を指し、手順書が文書を指す', DOC.includes('check/routine/monthly-kaitei-watch.md') && RT.includes('check/kaitei/kaitei-r9.md'));

console.log('\n— B. 表 —');
const realDay = (x) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(x || ''); if (!m) return false; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
const last = (DOC.match(/^- 最後に読み直した日: (\d{4}-\d{2}-\d{2})/m) || [])[1];
t('最後に読み直した日が実在の日で、読めなかった頁の行がある', realDay(last) && /^- 読めなかった頁: .+/m.test(DOC));
/* 見出しごとに表の行（区切りと見出しの行を除く）を取り出す */
function rowsOf(head) {
  const i = DOC.indexOf('\n' + head); if (i < 0) return null;
  const rest = DOC.slice(i + 1 + head.length); const j = rest.search(/\n#{2,3} /);
  return (j < 0 ? rest : rest.slice(0, j)).split('\n').filter((l) => /^\|/.test(l) && !/^\|[-| ]+\|$/.test(l)).slice(1);
}
const src = rowsOf('### 資料') || [];
const ids = src.map((r) => (r.split('|')[1] || '').trim());
t('資料の表: 行があり、記号が重ならない', src.length >= 5 && new Set(ids).size === ids.length && ids.every((x) => /^D\d+$/.test(x)), ids);
const ONE = /^https:\/\/(www\.mhlw\.go\.jp|public-comment\.e-gov\.go\.jp|laws\.e-gov\.go\.jp|www\.kanpo\.go\.jp)\//;
t('資料の表: どの行も一次資料の住所と確かめた日を持ち、最後に読み直した日より後の日が無い', src.every((r) => {
  const c = r.split('|').map((x) => x.trim()); const u = c[3].match(/https?:\/\/[^\s|)）]+/g) || [];
  return u.length > 0 && u.every((x) => ONE.test(x)) && realDay(c[4]) && c[4] <= last;
}), src.filter((r) => !/\d{4}-\d{2}-\d{2} \|$/.test(r)).length);
const urls = DOC.match(/https?:\/\/[^\s|)）]+/g) || [];
t('文書のどこにも一次資料でない住所が無い', urls.every((u) => ONE.test(u)), urls.filter((u) => !ONE.test(u)));
['### 1-1.', '### 1-2.', '### 1-3.', '### 1-3b.'].forEach((h) => {
  const rs = rowsOf(h) || [];
  const bad = rs.filter((r) => { const k = r.match(/D\d+/g) || []; return !k.length || !k.every((x) => ids.includes(x)); });
  t(h + ' の表: 行があり、どの行も資料の表にある記号を根拠に持つ', rs.length > 0 && bad.length === 0, bad.map((r) => r.slice(0, 30)));
});
t('未定の表に行がある', (rowsOf('### 1-4.') || []).length > 0);
t('切り替わる日の表に行があり、日付が月の形', (rowsOf('### 切り替わる日') || []).length >= 3 && (rowsOf('### 切り替わる日') || []).every((r) => /^\| 20\d{2}-(0[1-9]|1[0-2])/.test(r)));
t('守ることの3つが先頭にある', /告示の前に新しい値を入れない・一次資料で確かめられない値は入れない・請求の中身を自動で変えない/.test(DOC));

console.log('\n— C. 手順書 —');
t('値を入れない', /\*\*値を入れない。\*\*/.test(RT) && /画面・計算・報酬マスタ・試験の値には触らない/.test(RT));
t('一次資料で確かめた事だけ・推測で埋めない', /\*\*一次資料で確かめた事だけを書く。\*\*/.test(RT) && /\*\*推測で埋めない。\*\*/.test(RT));
t('読めなかった月を「変更なし」と書かない', /読めなかった月を「変更なし」と書かない/.test(RT));
t('取り込みはしない（代表者が取り込む）', /\*\*取り込みはしない\*\*/.test(RT));
const rurls = RT.match(/https?:\/\/[^\s|)）]+/g) || [];
t('読む頁は一次資料の置き場だけ', rurls.length >= 5 && rurls.every((u) => ONE.test(u)), rurls);
t('確かめた日は開いて読んだ資料だけ進める・人のいない回は専用アカウントで push', /\*\*確かめた日は、開いて読んだ資料だけ進める。\*\*/.test(RT) && /所有者の資格では push しない/.test(RT) && /main から取り直し/.test(RT));

console.log('\n' + ok + ' 件合格・' + ng + ' 件不合格');
process.exit(ng ? 1 : 0);
