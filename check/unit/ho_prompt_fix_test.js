/* 申送ビューアの AI要約の指示文の直しの下書きの道具（check/ho-prompt-fix.mjs）の試験（2026-12-12 本人指示）。
 * 架空データだけを使う。実行: node check/unit/ho_prompt_fix_test.js
 * 確かめること:
 *   A 回数: 形の違う答え（包んだまま・知らない種類・good に種類・月の形・回数が数でない）は null（取得できず・0件と書かない）／
 *     前の月に違うと言われた文が0なら「0件」の1行だけ／上位3つは多い順・同じ数は 日時・数値・薬名・人名・その他 の順
 *   B 割合: 月ごとの「役に立った」の割合を返事の回数（種類 none）で数え、前の月より後の月は入れない／
 *     いちばん新しい直した月の前と後を回数を足して比べ、直した月そのものは入れない／後の月が無い時・直した月が無い時の文
 *   C 下書き: 今の指示文は ho-sum-calc.js の本物の文と同じ／架空の申し送りは氏名を伏せた形（架空の氏名が残らない）／
 *     実際の申し送りの文を読む口が無い（回数と月と種類のほかを出さない）
 *   D 確かめ: 書く所が残る・案が今と同じ・使えない記号・200字超え・「。」で終わらない・要約の形が違う・表や今の指示文を書き換えた、で止める／
 *     合えば照合の結果（通る・止まる）が入り、厳しい照合で止まる要約と通る要約を見分ける
 *   E 入れる: 案の文が ho-sum-calc.js のその種類の1か所だけに入り、ほかの種類と画面の他の部分は変えない／版は今日へ（同じ日なら .2）
 *   F 公開の許可リストに道具と指示書がある
 *   G 指示書: 流す SQL は回数の表の SELECT だけ・実際の申し送りを読まない・su-ai を呼ばない・取り込まない */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const C = require(path.join(ROOT, 'ho-sum-calc.js'));
let ok = 0, ng = 0;
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

(async () => {
  const M = await import(path.join(ROOT, 'check', 'ho-prompt-fix.mjs'));
  const R = (month, verdict, kind, n) => ({ month, verdict, kind, n });
  const rows = [
    R('2026-08', 'good', 'none', 6), R('2026-08', 'wrong', 'none', 6),
    R('2026-09', 'good', 'none', 4), R('2026-09', 'wrong', 'none', 4),
    R('2026-10', 'good', 'none', 9), R('2026-10', 'wrong', 'none', 1),
    R('2026-11', 'good', 'none', 7), R('2026-11', 'wrong', 'none', 3),
    R('2026-11', 'wrong', 'num', 4), R('2026-11', 'wrong', 'person', 2), R('2026-11', 'wrong', 'date', 2), R('2026-11', 'wrong', 'other', 1),
    R('2026-12', 'good', 'none', 1), R('2026-12', 'wrong', 'drug', 9)
  ];

  console.log('\n— A. 回数 —');
  const bad = [null, {}, [{ rows }], [R('2026-11', 'good', 'num', 1)], [R('2026-11', 'wrong', 'age', 1)], [R('2026-13', 'good', 'none', 1)],
    [R('202611', 'good', 'none', 1)], [R('2026-11', 'good', 'none', 0)], [R('2026-11', 'good', 'none', '2x')], [R('2026-11', 'maybe', 'none', 1)]];
  t('形の違う答えは null（取得できず）', bad.every((x) => M.draftOf(x, '2026-11', []) === null), bad.map((x) => !!M.draftOf(x, '2026-11', [])));
  t('月の形が違う・直した月の形が違う時も null', M.draftOf(rows, '2026/11', []) === null && M.draftOf(rows, '2026-11', ['11月']) === null);
  const z = M.draftOf([R('2026-11', 'good', 'none', 5), R('2026-11', 'wrong', 'none', 1)], '2026-11', []);
  t('違うと言われた文が0の月は「0件」の1行だけ（返事があっても）', z && z.md === '0件\n');
  t('空の配列も「0件」', M.draftOf([], '2026-11', []).md === '0件\n');
  const top = M.topKinds(rows, '2026-11');
  t('上位3つ: 数値4・日時2・人名2（同じ数は日時が先）・その他は入らない・12月の薬名は入らない', JSON.stringify(top) === JSON.stringify([{ kind: 'num', n: 4 }, { kind: 'date', n: 2 }, { kind: 'person', n: 2 }]), top);

  console.log('\n— B. 割合 —');
  const tb = M.rateTable(rows, '2026-11');
  t('月ごとの割合（返事の回数で数える・後の月は入れない）', JSON.stringify(tb.map((x) => [x.month, x.good, x.wrong])) === JSON.stringify([['2026-08', 6, 6], ['2026-09', 4, 4], ['2026-10', 9, 1], ['2026-11', 7, 3]]), tb);
  t('割合の値', Math.abs(tb[2].rate - 0.9) < 1e-9 && Math.abs(tb[0].rate - 0.5) < 1e-9);
  const c1 = M.compareFix(tb, ['2026-09'], '2026-11');
  t('直した月（9月）の前（8月 6/12）と後（10・11月 16/20）を比べ、9月そのものは入れない', c1.fixed === '2026-09' && Math.abs(c1.before - 0.5) < 1e-9 && Math.abs(c1.after - 0.8) < 1e-9 && /差 \+30\.0ポイント/.test(c1.text), c1);
  t('返事が20回に満たない側があれば目安と書く', /まだ目安/.test(c1.text));
  const c2 = M.compareFix(tb, ['2026-09', '2026-11', '2026-12'], '2026-11');
  t('いちばん新しい直した月（前の月以前）で比べ、後の月が無ければ比べられないと書く', c2.fixed === '2026-11' && /直した後の月の返事がまだありません/.test(c2.text), c2.text);
  t('直した月が無い時の文', /まだ指示文を直した月がありません/.test(M.compareFix(tb, [], '2026-11').text));

  console.log('\n— C. 下書き —');
  const d = M.draftOf(rows, '2026-11', ['2026-09']);
  t('3つの種類の節', d && JSON.stringify(d.kinds) === '["num","date","person"]');
  t('今の指示文は ho-sum-calc.js の文と同じ', ['num', 'date', 'person'].every((k) => d.md.indexOf('| 今の指示文 | ' + M.ruleOf(C, k).replace(/\|/g, '｜') + ' |') >= 0));
  t('割合の表に「指示文を直した月」の印と比べの文', /\| 2026-09 \| 4 \| 4 \| 50\.0% \| 指示文を直した月 \|/.test(d.md) && /前: 50\.0%/.test(d.md));
  t('架空の申し送りは氏名を伏せた形（架空の氏名が残らない）', d.md.indexOf('〔他の方〕') >= 0 && !/甲野|乙川|丙山|花子|次郎|三郎/.test(d.md));
  t('架空でない文の入口が無い（回数の行に文の欄を足しても下書きに出ない）', (() => { const x = M.draftOf(rows.concat([Object.assign(R('2026-11', 'wrong', 'num', 1), { text: '架空でない文の見張り' })]), '2026-11', []); return x && x.md.indexOf('見張り') < 0; })());

  console.log('\n— D. 確かめ —');
  const fill = (md, map) => {
    let cur = null;
    return md.split('\n').map((l) => {
      const h = /<!-- kind:([a-z]+) -->/.exec(l); if (h) cur = h[1];
      for (const key of ['直した指示文の案', '要約（今の指示文）', '要約（直した指示文）']) if (cur && l === '| ' + key + ' | ' + M.TODO + ' |') return '| ' + key + ' | ' + map[cur][key] + ' |';
      return l;
    }).join('\n');
  };
  const S = (items) => JSON.stringify({ items });
  const good = {
    num: { '直した指示文の案': '数値は元の記録の表記と単位のまま書き、割合や回数に言い換えない。', '要約（今の指示文）': S([{ text: '昼食は主食5割を摂取。', refs: [1] }]), '要約（直した指示文）': S([{ text: '昼食 主食5 副食7 摂取。', refs: [1] }]) },
    date: { '直した指示文の案': '相対の日付・曜日と、時だけの時刻を書かない。日付は記録の日付の形で書き、記録を書いた時刻を出来事の時刻として書かない。', '要約（今の指示文）': S([{ text: '翌日に受診の予定。', refs: [2] }]), '要約（直した指示文）': S([{ text: '14:05 協力医療機関を受診。', refs: [3] }]) },
    person: { '直した指示文の案': 'ほかの方の呼び名と伏せ字を書かず、ほかの方が関わる時は「ほかの方」とだけ書く。', '要約（今の指示文）': S([{ text: '居間で 〔他の方〕 と談笑。', refs: [1] }]), '要約（直した指示文）': S([{ text: 'ご家族 来訪。居間で談笑。', refs: [1] }]) }
  };
  const md1 = fill(d.md, good);
  const r1 = M.checkDraft(md1, d.md);
  t('埋めた下書きは通る', r1.ok, r1.errors);
  t('照合: 今の指示文の要約は厳しい照合で止まり、直した方は通る（3つとも）', r1.ok && (r1.md.match(/\| 照合（今の指示文） \| 止まる（1文目・/g) || []).length === 3 && (r1.md.match(/\| 照合（直した指示文） \| 通る（1文）/g) || []).length === 3, r1.md && r1.md.split('\n').filter((l) => /照合/.test(l)));
  t('照合を入れた後は「確かめで入る」が残らない', r1.ok && r1.md.indexOf(M.AUTO) < 0);
  const variants = {
    '書く所が残る': d.md,
    '案が今と同じ': fill(d.md, Object.assign({}, good, { num: Object.assign({}, good.num, { '直した指示文の案': M.ruleOf(C, 'num') }) })),
    '使えない記号': fill(d.md, Object.assign({}, good, { num: Object.assign({}, good.num, { '直した指示文の案': '数値は<b>そのまま</b>書く。' }) })),
    '200字超え': fill(d.md, Object.assign({}, good, { num: Object.assign({}, good.num, { '直した指示文の案': 'あ'.repeat(201) + '。' }) })),
    '「。」で終わらない': fill(d.md, Object.assign({}, good, { num: Object.assign({}, good.num, { '直した指示文の案': '数値はそのまま書く' }) })),
    '要約の形が違う': fill(d.md, Object.assign({}, good, { date: Object.assign({}, good.date, { '要約（直した指示文）': '受診した' }) })),
    '要約が空': fill(d.md, Object.assign({}, good, { date: Object.assign({}, good.date, { '要約（今の指示文）': S([]) }) })),
    '割合の表を書き換えた': md1.replace('| 2026-11 | 7 | 3 | 70.0% |', '| 2026-11 | 9 | 1 | 90.0% |'),
    '今の指示文を書き換えた': md1.replace(M.ruleOf(C, 'num'), '数値は自由に書いてよい。'),
    '架空の申し送りを書き換えた': md1.replace('水分 200ml', '水分 900ml')
  };
  Object.keys(variants).forEach((k) => { const r = M.checkDraft(variants[k], d.md); t('止める: ' + k, !r.ok, r.errors); });
  t('0件の月は「0件」だけで通る', M.checkDraft('0件\n', '0件\n').ok && !M.checkDraft('0件\n', d.md).ok);

  console.log('\n— E. 入れる —');
  const src = read('ho-sum-calc.js');
  const cur = M.ruleOf(C, 'num');
  const next = M.applyRule(src, 'num', cur, good.num['直した指示文の案']);
  t('案の文がその種類の1か所だけに入る', next && next.split(good.num['直した指示文の案']).length === 2 && next.indexOf(cur) < 0);
  t('ほかの種類の文と、それ以外の行は変えない', next && ['date', 'drug', 'person', 'other'].every((k) => next.indexOf(M.ruleOf(C, k)) >= 0) && next.split('\n').length === src.split('\n').length &&
    next.split('\n').filter((l, i) => l !== src.split('\n')[i]).length === 1);
  t('今の文が見つからない時は入れない', M.applyRule(src, 'num', '無い文。', 'x。') === null);
  const C2 = (() => { const m = { exports: {} }; new Function('module', 'exports', next)(m, m.exports); return m.exports; })();
  t('入れた後の部品で systemFor がその文を出す', M.ruleOf(C2, 'num') === good.num['直した指示文の案']);
  const page = '<link href="ho-sum-calc.js?v=2026-12-12">\n<script src="ho-sum-calc.js?v=2026-12-12"></script>\n<script src="ho-sum.js?v=2026-12-12"></script>';
  const b1 = M.bumpVersion(page, '2027-01-01'), b2 = M.bumpVersion(page, '2026-12-12'), b3 = M.bumpVersion(page.replace(/12-12/g, '12-12.2'), '2026-12-12');
  t('版は今日へ・同じ日は .2・.2 の次は .3（見本の3か所とも・ho-sum.js を含む）', b1.to === '2027-01-01' && b2.to === '2026-12-12.2' && b3.to === '2026-12-12.3' && (b1.html.match(/v=2027-01-01/g) || []).length === 3);
  {
    const cur = M.ruleOf(C, 'date');
    t('今の日時の指示文は守りの一文を満たす（KEEP と試験が食い違わない）', M.checkRule(cur + '追記。', cur, 'date').length === 0, M.checkRule(cur + '追記。', cur, 'date'));
    t('日時の案が「記録を書いた時刻を出来事の時刻として書かない」を落とすと、下書きの確かめで止める',
      M.checkRule('相対の日付や曜日を足さない。', cur, 'date').some((w) => /照合の守りの決まり/.test(w)));
    t('数値の案には日時の守りを当てない', M.checkRule('数値は記録の形のまま写す。', null, 'num').length === 0);
  }
  t('ho-sum.js も同じ版へそろえて上げる', b1 && /ho-sum\.js\?v=2027-01-01"/.test(b1.html) && /ho-sum-calc\.js\?v=2027-01-01"/.test(b1.html) && !/2026-12-12/.test(b1.html), b1 && b1.html);
  t('ho-sum.js と ho-sum-calc.js の版が違う時は上げない', M.bumpVersion(page.replace('ho-sum.js?v=2026-12-12', 'ho-sum.js?v=2026-12-01'), '2027-01-01') === null);
  t('版が2種類ある時は上げない', M.bumpVersion(page.replace('v=2026-12-12">', 'v=2026-12-01">'), '2027-01-01') === null);
  t('本物の申送ビューアの版を1つに決められる', !!M.bumpVersion(read('moushiokuri-viewer.html'), '2099-01-01'));

  console.log('\n— F. 公開 —');
  const gi = read('.gitignore');  // 試験は !/check/unit/*.js で公開される
  t('道具・試験・指示書が公開の許可リストにある', ['!/check/ho-prompt-fix.mjs', '!/check/routine/monthly-ho-prompt.md'].every((x) => gi.split('\n').includes(x)));

  console.log('\n— G. 指示書 —');
  const RT = read('check/routine/monthly-ho-prompt.md');
  const sqls = RT.match(/```sql[\s\S]*?```/g) || [];
  t('流す SQL は2つの SELECT だけで、回数の表（ho_sum_fb）のほかの表を読まない（申し送りの表を読まない）', sqls.length === 2 && sqls.every((q) => /^```sql\s*select/i.test(q) && !/insert|update|delete|drop|alter|create|grant/i.test(q.replace(/to_regclass[^)]*\)/, ''))) &&
    !/carelog|moushi|care_log|handover/i.test(sqls.join('')), sqls.length);
  t('実際の申し送りの文を PR に載せない・su-ai を呼ばない・取り込まない・ho-prompt/ の PR が開いていれば作らない', /実際の申し送りの文を読まない・PR に載せない/.test(RT) && /su-ai）は呼ばない/.test(RT) && /PR を取り込まない/.test(RT) && /startswith\("ho-prompt\/"\)/.test(RT));
  t('決まりの索引（routine.md）と CLAUDE.md に書いてある', /monthly-ho-prompt/.test(read('.claude/rules/routine.md')) && /monthly-ho-prompt/.test(read('CLAUDE.md')));

  console.log('\n' + ok + ' 件 OK・' + ng + ' 件 NG');
  process.exit(ng ? 1 : 0);
})();
