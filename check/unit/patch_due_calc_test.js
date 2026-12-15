/* 貼り薬カレンダーの「貼った印」の数え方の読み取り（patch-due-calc.js）と、印の欄・メニューの札の守りの試験（2026-12-12 本人指示）
   実行: node check/unit/patch_due_calc_test.js
   守ること:
     1. 答えの形が1つでも違えば null（帯・札を出さない）。日付は実在する日・前日以前だけ
     2. 札の文は人数と日付だけ（0人は出さない）
     3. 現場の端末は姓だけ（切れ目は空白だけ・推測しない）・同じ姓は (1)(2) で見分ける・事務所はそのまま
     4. 名簿に無い方は氏名を出さず人数だけ・数え始めていない方は数えない・並びは名簿の並び
     5. 印の欄（patch-marks.js）と札（su-patch-due-badge.js）は端末に書かない・console に出さない・innerHTML を使わない・Google へ読みに行かない
     6. 画面とメニューが部品を同じ版で読み、カレンダーの紙は一覧の印刷の時だけ隠れる
   ★公開リポジトリ。氏名は架空（記号的な漢字）だけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const D = require(path.join(ROOT, 'patch-due-calc.js'));

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 1. 形 */
const good = { ok: true, ver: 1, today: '2026-12-12', rows: [
  { id: 'r1', tracked: true, miss: ['2026-12-10', '2026-12-11'], today: 'due' },
  { id: 'r2', tracked: true, miss: [], today: 'done' },
  { id: 'r3', tracked: false, miss: [], today: 'due' },
  { id: 'r4', tracked: true, miss: ['2026-12-11'], today: 'stop' },
  { id: 'r9', tracked: true, miss: ['2026-12-11'], today: 'due' }
] };
const L = D.normList(good);
t('1a 正しい形は読む', L && L.today === '2026-12-12' && L.rows.length === 5);
const bad = (f) => { const c = JSON.parse(JSON.stringify(good)); f(c); return D.normList(c); };
t('1b 形違いは null', [
  (c) => { c.ok = false; }, (c) => { c.ver = 2; }, (c) => { c.today = '2026-02-30'; }, (c) => { c.rows = {}; },
  (c) => { c.rows[0].id = '<b>'; }, (c) => { c.rows[0].id = 'r2'; }, (c) => { c.rows[0].tracked = 'yes'; },
  (c) => { c.rows[0].today = 'late'; }, (c) => { c.rows[0].miss = ['2026-12-12']; }, (c) => { c.rows[0].miss = ['12/10']; },
  (c) => { c.rows[0].miss = Array(8).fill('2026-12-01'); }
].every((f) => bad(f) === null));
t('1c null・文字は null', D.normList(null) === null && D.normList('x') === null);
t('1d 人数の口', eq(D.normCount({ ok: true, ver: 1, today: '2026-12-12', late: 2, todo: 3 }), { today: '2026-12-12', late: 2, todo: 3 })
  && D.normCount({ ok: true, ver: 1, today: '2026-12-12', late: -1, todo: 0 }) === null
  && D.normCount({ ok: true, ver: 1, today: '2026-12-12', late: 1.5, todo: 0 }) === null
  && D.normCount({ ok: true, ver: 1, today: 'x', late: 1, todo: 0 }) === null);

/* 2. 札 */
t('2a 札は人数と日付だけ', D.badgeText({ today: '2026-12-12', late: 2, todo: 0 }) === '予定日を過ぎて印なし2人（12/12時点）');
t('2b 0人・形違いは出さない', D.badgeText({ today: '2026-12-12', late: 0, todo: 5 }) === '' && D.badgeText(null) === '');

/* 3. 姓だけ */
const lf = D.labeler(['甲山 一郎', '乙川 二子', '甲山 三太', '丙丁戊己', '辛壬'], true);
t('3a 空白で切って姓だけ・同じ姓は番号', lf('乙川 二子') === '乙川' && lf('甲山 一郎') === '甲山(1)' && lf('甲山 三太') === '甲山(2)');
t('3b 空白の無い氏名は推測しない（先頭と…）', lf('丙丁戊己') === '丙丁…' && lf('辛壬') === '辛…');
t('3c 名は出さない', !/一郎|三太|二子/.test([lf('甲山 一郎'), lf('甲山 三太'), lf('乙川 二子')].join()));
t('3d 事務所はそのまま', D.labeler(['甲山 一郎'], false)('甲山 一郎') === '甲山 一郎');
t('3e 敬称は外してから切る', D.labeler(['庚 子 様'], true)('庚 子 様') === '庚');

/* 4. 材料 */
const roster = [{ id: 'r2', name: '乙川 二子', room: '102' }, { id: 'r1', name: '甲山 一郎', room: '101' }, { id: 'r3', name: '丙丁戊己', room: '103' }, { id: 'r4', name: '辛壬', room: '104' }];
const P = D.plan(L, roster, false);
t('4a 印なしは名簿に居る数えている方だけ・名簿の並び', eq(P.late.map((x) => x.id), ['r1', 'r4']));
t('4b 名簿に無い方は人数だけ', P.lateUnknown === 1 && P.todoUnknown === 1 && !JSON.stringify(P).includes('r9'));
t('4c 今日まだ・済み・やめた・数え始め前', eq(P.todo.map((x) => x.id), ['r1']) && eq(P.done.map((x) => x.id), ['r2'])
  && eq(P.stop.map((x) => x.id), ['r4']) && eq(P.untracked.map((x) => x.id), ['r3']));
t('4d 数え始め前の方は todo に入れない', !P.todo.some((x) => x.id === 'r3'));
const PF = D.plan(L, roster, true);
t('4e 現場は姓だけ', PF.late[0].label === '甲山' && PF.late[0].room === '101');
t('4f 名簿が無ければ全員人数だけ', D.plan(L, [], false).lateUnknown === 3 && D.plan(L, null, false).late.length === 0);
{
  const g2 = JSON.parse(JSON.stringify(good));
  g2.rows.push({ id: 'r5', tracked: false, miss: [], today: 'notyet', stopDay: null });
  g2.rows[3].stopDay = '2026-12-09';
  const L2 = D.normList(g2);
  t('1e 開始日が先（notyet）とやめた印の日（stopDay）を読む', L2 && L2.rows[5].today === 'notyet' && L2.rows[3].stopDay === '2026-12-09' && L2.rows[0].stopDay === null);
  t('1f やめた印の日の形違い・今日より先は null', bad((c) => { c.rows[3].stopDay = '2026-12-13'; }) === null && bad((c) => { c.rows[3].stopDay = '12/9'; }) === null && bad((c) => { c.rows[3].stopDay = 5; }) === null);
  const r5 = { id: 'r5', name: '戊田 五郎', room: '105' };
  const g3 = JSON.parse(JSON.stringify(g2)); g3.rows[5].tracked = true;
  const P2 = D.plan(D.normList(g3), roster.concat([r5]), false);
  t('4h 開始日が先の方は later に入れ、今日まだ・人数に数えない', P2.later.length === 1 && P2.later[0].id === 'r5' && !P2.todo.some((x) => x.id === 'r5') && D.plan(D.normList(g3), roster, false).todoUnknown === 1);
  t('4i やめた印の日を行に渡す', D.plan(L2, roster, false).stop.concat(D.plan(L2, roster, false).late).some((x) => x.stopDay === '2026-12-09'));
  /* 前の日の貼った日（統合 0207） */
  const g4 = JSON.parse(JSON.stringify(g2)); g4.rows[1].doneDays = ['2026-12-09', '2026-12-11'];
  const L3 = D.normList(g4);
  const P3 = L3 ? D.plan(L3, roster, false) : null;
  t('4j 前の日の貼った日を読み、行に渡す・無い時は空', L3 && L3.rows[1].doneDays.join() === '2026-12-09,2026-12-11' && L3.rows[0].doneDays.length === 0
    && P3.done.concat(P3.todo, P3.late, P3.stop, P3.untracked).some((x) => x.doneDays.join() === '2026-12-09,2026-12-11'));
  const bad3 = (f) => { const c = JSON.parse(JSON.stringify(g4)); f(c); return D.normList(c); };
  t('4k 前の日の貼った日の形違い（今日・先の日・並びが逆・重なり・8日以上・配列でない）は一覧ごと捨てる',
    [(c) => { c.rows[1].doneDays = [c.today]; }, (c) => { c.rows[1].doneDays = ['2026-12-13']; }, (c) => { c.rows[1].doneDays = ['2026-12-11', '2026-12-09']; },
     (c) => { c.rows[1].doneDays = ['2026-12-09', '2026-12-09']; }, (c) => { c.rows[1].doneDays = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08']; },
     (c) => { c.rows[1].doneDays = '2026-12-09'; }, (c) => { c.rows[1].doneDays = ['12/9']; }, (c) => { c.rows[1].undoneDays = [c.today]; }, (c) => { c.rows[1].undoneDays = 'x'; }].every((f) => bad3(f) === null));
  const g5 = JSON.parse(JSON.stringify(g4)); g5.rows[1].undoneDays = ['2026-12-10'];
  const L5 = D.normList(g5);
  t('4l 取り消した貼った日を読み、行に渡す・無い時は空', L5 && L5.rows[1].undoneDays.join() === '2026-12-10' && L5.rows[0].undoneDays.length === 0);
}
t('4g 形違いの名簿の行は使わない', D.plan(L, [{ id: 'r1' }, { id: 'r1', name: 7 }], false).late.length === 0);

/* 5. 部品の守り */
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const PM = strip(read('patch-marks.js')), BG = strip(read('su-patch-due-badge.js')) + '\n' + strip(read('su-tile-badge.js')),   /* 札の作りは共通の部品（2026-12-16 共通化） */ CALC = strip(read('patch-due-calc.js'));
for (const [nm, src] of [['patch-marks.js', PM], ['su-patch-due-badge.js', BG], ['patch-due-calc.js', CALC]]) {
  t('5a ' + nm + ' は端末に書かない', !/(localStorage|sessionStorage)\.(setItem|removeItem|clear)|indexedDB|document\.cookie/.test(src));
  t('5b ' + nm + ' は console に出さない・innerHTML を使わない', !/console\.|innerHTML|insertAdjacentHTML|outerHTML/.test(src));
}
t('5c 印の欄は Google へ読みに行かない（名簿の口の代わりの関数は何も読まない）', /var noGas = function \(\) \{ return Promise\.resolve\(null\); \};/.test(PM)
  && !/script\.google|gasCall|fetch\(/.test(PM));
t('5d 印は送信待ちを作らない（送れなければ知らせるだけ）', !/queue|pending|retry/i.test(PM.replace(/送れなかった/g, '')));
t('5e 印の欄は口が無い時に欄ごと隠す', /PGRST202/.test(PM) && /box\.hidden = true/.test(PM));
t('5f 札は人数の口だけを呼ぶ（一覧の口を呼ばない）', /rpc: 'patch_due_count',/.test(BG) && /fieldOk: true,/.test(BG) && /A\.client\(\)\.rpc\(o\.rpc\)/.test(BG) && !/patch_due_list|patch_mark_put/.test(BG));
t('5g 印の欄は世代で遅れた答えを捨てる', (PM.match(/gen !== pmGen/g) || []).length >= 3);

t('5h 確かめの通信の失敗は「ログインしていない」と分ける・確かめ全体を打ち切る', /st\.status === A\.STATUS\.ERROR\) return \{ ng: true \}/.test(PM) && /return timeout\(auth\(\)/.test(PM));
t('5i 一覧を刷る時は印刷の止めを付け直し、後片づけは3秒待つ', /classList\.add\('pm-printing'\);\s*stopSync\(\);/.test(PM) && /CLEAR_MS = 3000/.test(PM) && /setTimeout\(endPrint, CLEAR_MS\)/.test(PM));
/* 0206 の氏名だけの口で読んだ名簿は控えに置かない（rosterKeep・反証レビュー 2026-12-12）ので、控えを使う条件に rosterKeep が入った */
t('5j 名簿は端末の用途ごとに1回だけ読む（世代で捨てない控え）', /if \(roster && rosterKeep && rosterField === field\) return Promise\.resolve\(roster\);/.test(PM) && !/rosterGen/.test(PM));
t('5k 札は戻る・画面に戻った時に30秒の間は聞き直さない', /AGAIN_MS = 30000/.test(BG) && /if \(Date\.now\(\) - lastAt >= AGAIN_MS\) run\(\);/.test(BG));

/* 6. 画面・メニュー */
const HTML = read('patch-calendar.html'), IDX = read('index.html');
const ver = (src, f) => (src.match(new RegExp('src="' + f.replace(/\./g, '\\.') + '\\?v=([0-9.-]+)"')) || [])[1];
t('6a 画面が3つの部品を読む', ver(HTML, 'patch-due-calc.js') && ver(HTML, 'patch-marks.js') && ver(HTML, 'su-res-read.js'));
t('6b メニューと画面で数え方の部品の版が同じ', ver(HTML, 'patch-due-calc.js') === ver(IDX, 'patch-due-calc.js') && !!ver(IDX, 'su-patch-due-badge.js'));
t('6c 一覧の紙は一覧の印刷の時だけ・カレンダーの紙を隠すのもその時だけ',
  /#pmSheet \{ display: none; \}/.test(HTML) && /html\.pm-printing body > \*:not\(#pmSheet\) \{ display: none !important; \}/.test(HTML)
  && /html\.pm-printing body > section#pmSheet \{ display: block !important;/.test(HTML));   /* 現場の端末の止めの紙（詳細度 1,1,2）より強く（1,1,3） */
t('6d 印の欄と帯は紙に出さない', /id="pmBand"[^>]*/.test(HTML) && /class="hint warn pmband noprint"/.test(HTML) && /class="cd pm noprint"/.test(HTML));
t('6e 一覧の紙に施設名と印刷日の印', /<section id="pmSheet"[\s\S]*data-su-print-head="name date"[\s\S]*<\/section>/.test(HTML));
t('6f メニューは組み立て直した後に札を付け直す', /pdApply\(\);\s*drawToday\(\);/.test(IDX) && /SUPatchDueBadge\.start\(main\)/.test(IDX));
t('6h 画面は印刷の止めの付け直しを一覧の部品に渡す', /window\.pcFieldStopSync = pcFieldStopSync;/.test(HTML));
t('6g 現場の端末の印刷の止めは一覧の印刷の間だけ外す', /var pmCl = document\.documentElement\.classList;\s*if \(pmCl && typeof pmCl\.contains === 'function' && pmCl\.contains\('pm-printing'\)\) return '';/.test(HTML));

console.log(`\n${pass} 件合格 / ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
