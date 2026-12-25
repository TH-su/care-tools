/* 「最初の30分」で分からなかった手順の書き直しの下書きの道具（check/help-rewrite.mjs）と、使い方の頁の運用の節の試験（2026-12-12 本人指示）。
 * 架空データだけを使う。実行: node check/unit/help_rewrite_test.js
 * 確かめること:
 *   A 今の文: 本物の help.html から4つの役割×5つの手順（20）の見出し・説明の段・絵が取れる（文の中身は見ない＝月次の言い換えで変わってよい）
 *   B〜D は架空の頁（下の fakePage・本物の頁と同じ形）で確かめる（本物の文に頼ると、定期タスクが言い換えた月に試験が落ちて PR が出せなくなる・反証レビュー 2026-12-12）
 *   B 下書き: 押された数が0の月（空の配列）は「0件」の1行だけ／読めない回数・形の違う答え（包んだまま・知らない印・hit でない行）は null（0件と書かない）／
 *     上位3つ（stuckTop の並び）に、今の文・短く言い換えた文・画面の絵（今）・画面の絵の差し替え案が並ぶ／
 *     回数・役割・番号・端末の種類のほか（氏名・端末の印・時刻）を出さない
 *   C 確かめ: 書く所が残る・今の文より長い・今の文に無いボタン名・使えない記号・住所・7桁の数字・絵の案が空・
 *     手順や今の文・絵の行を書き換えた（同じ回数から作り直した下書きと違う）で止める
 *   D 入れる: 言い換えた文が、その手順の説明の段だけに入り（見出し・絵・ほかの手順は変えない）、［名前］はボタンの名前の形になる
 *   E 運用の節: 最初の30分のすぐ後に1段で、次に入る職員1人・事務所が横で見ない・終わったら押された数を確かめる・名前を書かない・
 *     毎月1日・0件 を書く。公開の許可リストに道具と試験がある
 *     （2026-12-15 本人指示で、当日の紙・確かめる3つ・結果の1行の段と一覧を足したので「段は1つだけ」を「運用の段と1行の段の2つ・一覧1つ」に直した）
 *   F 通してもらう日（2026-12-15 本人指示）: かかった時間の区切り・前後の回数の差からの1行（名前・日・時刻なし）・1行から回数を読み戻す・
 *     運用の節の一覧へ足す（同じ1行は足さない・形の違う1行は足さない）・1行から書き直しの下書きを作る
 *   G 1人目と2人目の比べ（2026-12-19 本人指示）: 一覧の1行から役割ごとの表を作り直す・増減の文・2人分の1行は比べない・
 *     同じ役割が1行だけなら「まだありません」・名前・日・時刻を入れない・一覧のほかの所は変えない */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let ok = 0, ng = 0;
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const ROLES = ['care', 'nurse', 'office', 'admin'];

(async () => {
  const M = await import(path.join(ROOT, 'check', 'help-rewrite.mjs'));
  const REAL = read('help.html');
  const keys = ROLES.flatMap((r) => [1, 2, 3, 4, 5].map((s) => r + '-' + s));

  console.log('\n— A. 今の文（本物の頁・形だけ） —');
  const real = M.stepsOf(REAL);
  t('4つの役割×5つの手順（20）が全部取れる', keys.every((k) => real[k]) && Object.keys(real).length === 20, Object.keys(real));
  t('どの手順も見出し・説明の文・絵（help-img/…webp）がある', keys.every((k) => real[k] && real[k].title && real[k].plain.length > 10 && /^help-img\/[a-z0-9-]+\.webp$/.test(real[k].img)));
  t('本物の頁の説明の段を、そのまま入れ直すと頁が変わらない（読み方と入れ方が合う）', keys.every((k) => REAL.indexOf('</span>' + real[k].title.replace(/&/g, '&amp;') + '</p>') > 0 && REAL.indexOf('<p>' + real[k].body + '</p>') > 0));

  /* 架空の頁（本物と同じ形・文は架空） */
  const fakeStep = (r, s) => '        <li>\n          <div class="fs-grid">\n            <div class="fs-txt">\n' +
    '              <p class="fs-h" tabindex="-1"><span class="fs-n">' + s + '</span>架空の手順 ' + r + ' ' + s + ' を覚える</p>\n' +
    '              <p>メニューの <span class="key">見本の画面' + s + '</span> を開き、下のタブで <span class="key">見本のタブ</span> に切り替えて、見本の欄に架空の値を入れて確かめます。迷った時は見本の説明を最後まで読みます。</p>\n' +
    '              <p class="fs-more"><a href="#h-index">見本の使い方を見る</a></p>\n            </div>\n' +
    '            <figure class="fs-fig"><img src="help-img/first-fake-' + r + '-' + s + '.webp" width="390" height="740" alt="見本の画面の例（架空のデータ）"><figcaption>画面の例（架空のデータ）</figcaption></figure>\n' +
    '          </div>\n        </li>\n';
  const H = '<main>\n' + ROLES.map((r) => '    <div class="fs-role" id="first-' + r + '" role="region">\n      <ol class="fs-steps">\n' +
    [1, 2, 3, 4, 5].map((s) => fakeStep(r, s)).join('') + '      </ol>\n    </div>\n').join('') + '</main>\n';
  const steps = M.stepsOf(H);
  t('架空の頁からも20の手順が取れ、ボタンの名前は［名前］の形で読む', Object.keys(steps).length === 20 && /［見本の画面4］/.test(steps['care-4'].plain) && steps['care-4'].keys.indexOf('見本のタブ') >= 0);

  console.log('\n— B. 下書き —');
  const z = M.draftOf([], '2026-11', steps);
  t('押された数が0の月は「0件」の1行だけ', z && z.md === '0件\n' && z.total === 0);
  const okRow = { kind: 'hit', topic: 's30q-care-1-phone', n: 2 };
  const badShapes = [null, {}, [{ rows: [okRow] }], [okRow, { kind: 'hit', topic: 's30-care', n: 4 }], [okRow, { kind: 'hit', topic: 's30q-care-9-phone', n: 1 }],
    [okRow, { kind: 'hit', topic: 's30q-boss-1-pc', n: 1 }], [{ kind: 'miss', topic: 's30q-care-1-phone', n: 2 }], [{ kind: 'hit', topic: 's30q-care-1-phone', n: 0 }], [{ kind: 'hit', topic: 's30q-care-1-phone', n: '2x' }]];
  t('形の違う答え（包んだまま・知らない印・hit でない行・回数が数でない）は null（取得できず・0件と書かない）', badShapes.every((x) => M.draftOf(x, '2026-11', steps) === null), badShapes.map((x) => !!M.draftOf(x, '2026-11', steps)));
  const rows = [
    { kind: 'hit', topic: 's30q-care-4-phone', n: 5 }, { kind: 'hit', topic: 's30q-care-4-tablet', n: 1 },
    { kind: 'hit', topic: 's30q-office-2-pc', n: 3 }, { kind: 'hit', topic: 's30q-admin-1-pc', n: '2' },
    { kind: 'hit', topic: 's30q-nurse-3-phone', n: 1 },
  ];
  const d = M.draftOf(rows, '2026-11', steps);
  t('合計（12回・4つの手順）', d && d.total === 12 && /押された数 12回（手順 4 個）/.test(d.md), d && d.md.slice(0, 200));
  t('上位3つが多い順（介護職4・事務所2・管理者1）', d && JSON.stringify(d.keys) === '["care-4","office-2","admin-1"]', d && d.keys);
  const items = M.parseDraft(d.md);
  t('手順ごとに4つの行（今の文・短く言い換えた文・画面の絵（今）・画面の絵の差し替え案）が並ぶ',
    (d.md.match(/^\| 今の文 \| /mg) || []).length === 3 && (d.md.match(/^\| 短く言い換えた文 \| 〔ここに書く〕 \|$/mg) || []).length === 3 &&
    (d.md.match(/^\| 画面の絵（今） \| `help-img\//mg) || []).length === 3 && (d.md.match(/^\| 画面の絵の差し替え案 \| 〔ここに書く〕 \|$/mg) || []).length === 3);
  t('今の文は本物の頁の文のまま', d.md.indexOf('| 今の文 | ' + steps['office-2'].plain + ' |') >= 0);
  t('見出しは stuckTop の文（役割・番号・見出し・回数・端末の内訳）', /^## 1\. 介護職の4番目「架空の手順 care 4 を覚える」 … 6回（スマートフォン 5・タブレット 1） <!-- step:care-4 -->$/m.test(d.md));
  t('少なめに出ることと、名前が記録に無いことを書く', /まだ送られていない端末の分/.test(d.md) && /押した人の名前は記録にありません/.test(d.md));
  t('回数・役割・番号・端末の種類のほかを出さない（印・時刻の形が無い）', !/s30q-|\d{1,2}:\d{2}|T\d{2}:/.test(d.md));
  t('下書きの読み取り: 3つの手順の鍵', items.map((x) => x.key).join(',') === 'care-4,office-2,admin-1');

  console.log('\n— C. 確かめ —');
  t('書く所が残っていれば止める', !M.checkDraft(d.md, steps, d.md).ok && M.checkDraft(d.md, steps, d.md).errors.some((e) => /書く所/.test(e)));
  t('「0件」だけの下書きは、回数も0件の時だけ通る', M.checkDraft('0件\n', steps, '0件\n').ok && M.checkDraft('0件\n', steps, '0件\n').zero === true && !M.checkDraft('0件\n', steps, d.md).ok);
  t('作り直した下書きが無ければ通さない', !M.checkDraft(d.md, steps).ok);
  const st = steps['care-4'];
  const good = 'メニューの ［見本の画面4］ → ［見本のタブ］ で値を入れます。';
  t('短く・今の名前だけなら通る', M.checkRewrite(good, st).length === 0, M.checkRewrite(good, st));
  t('今の文より短くなければ止める', M.checkRewrite(st.plain + 'さらに', st).some((w) => /短くない/.test(w)));
  t('今の文に無いボタンの名前は止める', M.checkRewrite('［保存］ を押します。', st).some((w) => /無いボタン/.test(w)));
  t('使えない記号・住所・7桁の数字・空は止める', ['@someone に聞く', '<b>体重</b>', 'https://example.test を開く', '番号 12345678 を入れる', '', '〔ここに書く〕'].every((x) => M.checkRewrite(x, st).length > 0));
  t('［］の組が合わなければ止める', M.checkRewrite('［体重管理 を開く', st).length > 0);
  const fill = (md, rw, plan) => { let s = md; rw.forEach((x) => { s = s.replace('| 短く言い換えた文 | 〔ここに書く〕 |', '| 短く言い換えた文 | ' + x + ' |'); }); return s.split('〔ここに書く〕').join(plan); };
  const RW = [good, '［見本の画面2］ を開いて値を入れます。', '［見本のタブ］ で値を確かめます。'];
  t('絵の差し替え案が空なら止める', !M.checkDraft(fill(d.md, RW, ''), steps, d.md).ok);
  t('絵の差し替え案の @・7桁の数字・記号は止める', ['@someone に聞く', '番号 12345678 の画面', '<img>'].every((x) => !M.checkDraft(fill(d.md, RW, x), steps, d.md).ok));
  const filled = fill(d.md, RW, '見本のタブを開いた形でスマートフォンの幅で撮り直し、タブに目印を付ける');
  t('全部埋めれば通る', M.checkDraft(filled, steps, d.md).ok, M.checkDraft(filled, steps, d.md).errors);
  t('手順の鍵を上位3つ以外に書き換えると止める', !M.checkDraft(filled.replace('<!-- step:care-4 -->', '<!-- step:care-5 -->'), steps, d.md).ok);
  t('今の文・絵の行を書き換えると止める', !M.checkDraft(filled.replace('| 今の文 | メニューの', '| 今の文 | 書き換えた'), steps, d.md).ok &&
    !M.checkDraft(filled.replace('help-img/first-fake-care-4.webp', 'help-img/first-fake-care-5.webp'), steps, d.md).ok);

  console.log('\n— D. 入れる —');
  const H2 = M.applyDraft(H, filled, d.md);
  const s2 = M.stepsOf(H2);
  t('3つの手順の説明の段だけが言い換えた文になる', s2['care-4'].plain === good && s2['office-2'].plain === RW[1] && s2['admin-1'].plain === RW[2]);
  t('［名前］はボタンの名前の形（span.key）になる', /<p>メニューの <span class="key">見本の画面4<\/span> → <span class="key">見本のタブ<\/span> で値を入れます。<\/p>/.test(H2));
  t('ほかの手順・見出し・絵は変わらない', keys.filter((k) => ['care-4', 'office-2', 'admin-1'].indexOf(k) < 0).every((k) => s2[k].body === steps[k].body) &&
    keys.every((k) => s2[k].title === steps[k].title && s2[k].img === steps[k].img));
  t('変わった行は3行だけ', H.split('\n').filter((l, i) => l !== H2.split('\n')[i]).length === 3 && H.split('\n').length === H2.split('\n').length);
  let threw = false; try { M.applyDraft(H, d.md, d.md); } catch (e) { threw = true; }
  t('確かめに通らない下書きは入れない（例外で止める・頁は変えない）', threw);
  t('「0件」の下書きでは頁を変えない', M.applyDraft(H, '0件\n', '0件\n') === H);
  t('本物の頁でも、上位の手順の言い換えが説明の段だけに入る', (() => { const dr = M.draftOf([{ kind: 'hit', topic: 's30q-nurse-2-phone', n: 1 }], '2026-11', real);
    const one = real['nurse-2']; const rw = one.plain.replace(/。[^。]*。?$/, '。');
    const f2 = dr.md.replace('| 短く言い換えた文 | 〔ここに書く〕 |', '| 短く言い換えた文 | ' + rw + ' |').split('〔ここに書く〕').join('同じ画面を撮り直す');
    if (rw === one.plain || !M.checkDraft(f2, real, dr.md).ok) return 'skip';
    const R2 = M.applyDraft(REAL, f2, dr.md); return REAL.split('\n').filter((l, i) => l !== R2.split('\n')[i]).length === 1; })() === true);

  console.log('\n— E. 運用の節 —');
  const a = REAL.indexOf('id="fs-box"'), o = REAL.indexOf('id="ops-box"'), toc = REAL.indexOf('aria-labelledby="h-screens"');
  t('最初の30分の節のすぐ後（画面ごとの使い方の目次より前）にある', a > 0 && o > a && toc > o);
  const box = REAL.slice(o, REAL.indexOf('</section>', o));
  /* 2026-12-19 本人指示で一覧の下に「1人目と2人目の比べ」（小見出し h-ops-cmp・説明1段・表の箱）を足したので、段はその小見出しより上で数える（比べる側は G で確かめる） */
  const cmpAt = box.indexOf('<h3 id="h-ops-cmp"');
  const paras = (cmpAt > 0 ? box.slice(0, cmpAt) : box).match(/<p[\s>]/g) || [];
  t('比べる側は小見出し1つ・説明の段1つ・表の箱1つ（一覧の後）', cmpAt > box.indexOf('<ul id="ops-log"') && (box.match(/<h3 /g) || []).length === 1 && (box.slice(cmpAt).match(/<p class="muted" id="ops-cmp-note">/g) || []).length === 1 && (box.match(/<div id="ops-cmp"/g) || []).length === 1);
  t('見出しが1つ・段は運用の段と1行の段の2つ・結果の一覧が1つ', /<h2 id="h-ops">使い方の頁の運用（最初の30分を通してもらう日）<\/h2>/.test(box) && paras.length === 2 &&
    /<p id="ops-line">/.test(box) && (box.match(/<ul id="ops-log"/g) || []).length === 1);
  const P = (/<p id="ops-first30">([\s\S]*?)<\/p>/.exec(box) || [])[1] || '';
  t('次に入る職員1人に最初の30分を通してもらう', /次に入る職員1人/.test(P) && /「最初の30分で覚える5つ」/.test(P) && /30分を目安に1人で通して/.test(P));
  t('事務所が横で見ない', /事務所の人は横で見たり教えたりせず/.test(P));
  t('終わったら押された数を確かめる（メニューを開くと送られる・写しの見比べで前と比べる）', /終わったら/.test(P) && /メニューを一度開いて10秒ほどそのままに/.test(P) && /増えた数と手順を確かめます/.test(P) && /<a href="#h-shadow-check">写しの見比べ<\/a>/.test(P));
  t('名前を書かない・毎月1日・0件', /名前はどこにも書きません/.test(P) && /毎月1日/.test(P) && /「0件」とだけ残します/.test(P));
  t('写しの見比べの節が頁にある（リンク先）', /id="h-shadow-check"/.test(REAL));
  t('当日の紙・確かめる3つ（押された数・かかった時間・最後まで見たか）・始める前に控えると終わった後の1行のボタンを書く',
    /最初の30分を通す日の紙を印刷/.test(P) && /招待の QR は10分で切れる/.test(P) && /押された数（どの手順で何回）・かかった時間（10分ごとの目安）・最後まで見たかの3つ/.test(P) &&
    /始める前の数を控える/.test(P) && /終わった後の1行を作る/.test(P));
  const PL = (/<p id="ops-line">([\s\S]*?)<\/p>/.exec(box) || [])[1] || '';
  t('1行の形を書き、日・時刻・名前は書かない・押された手順の上位を書き直しの下書きへ回す', /年月｜役割｜最後まで：見た｜時間：20〜30分｜分からなかった：3番・スマートフォン 2回/.test(PL) &&
    /日・時刻・名前は書きません/.test(PL) && /書き直しの下書きへ回します/.test(PL));
  const HS = (() => { const vm = require('vm'); const b = {}; vm.runInNewContext(read('help-start.js'), b); return b.HelpStart; })();
  const logItems = (/<ul id="ops-log"[^>]*>([\s\S]*?)<\/ul>/.exec(box) || [])[1] || '';
  t('一覧の行は「まだありません。」か、決まった形の1行だけ', (logItems.match(/<li[^>]*>[\s\S]*?<\/li>/g) || []).every((li) => /^<li class="muted">まだありません。<\/li>$/.test(li) ||
    HS.parseDayLine(li.replace(/^<li>|<\/li>$/g, '')) !== null), logItems);

  console.log('\n— F. 通してもらう日（1行・時間） —');
  t('時間の区切り: 9分59秒→u10・10分→u20・29分→u30・30分→u45・59分→u60・60分→o60・負と数でない値は null',
    ['u10', 'u20', 'u30', 'u45', 'u60', 'o60'].join() === [599000, 600000, 29 * 60000, 30 * 60000, 59 * 60000, 3600000].map(HS.timeBucket).join() && HS.timeBucket(-1) === null && HS.timeBucket('x') === null);
  t('時間の印は s30m-<役割>-<区切り> で help_note の印の形に収まり、知らない役割では作らない', HS.timeTopic('office', 25 * 60000) === 's30m-office-u30' && /^[a-z][a-z0-9-]{0,23}$/.test(HS.timeTopic('office', 7200000)) &&
    HS.timeTopic('bogus', 1) === null && HS.parseTime('s30m-care-u99') === null && JSON.stringify(HS.parseTime('s30m-nurse-o60')) === '{"r":"nurse","b":"o60"}');
  const tt = HS.timeTable([{ kind: 'hit', topic: 's30m-care-u30', n: 2 }, { kind: 'hit', topic: 's30m-care-u30', n: 1 }, { kind: 'hit', topic: 's30m-bogus-u30', n: 5 }, { kind: 'miss', topic: '-', n: 3 }]);
  t('時間の表: 役割×区切りで足し、知らない印・miss は捨てる', tt.care.u30 === 3 && Object.values(tt).every((x) => Object.keys(x).length === 6) && tt.nurse.u30 === 0);
  const before = [{ kind: 'hit', topic: 's30q-care-3-phone', n: 4 }, { kind: 'hit', topic: 's30-care', n: 1 }, { kind: 'hit', topic: 'save', n: 7 }];
  const after = [{ kind: 'hit', topic: 's30q-care-3-phone', n: 6 }, { kind: 'hit', topic: 's30q-care-5-phone', n: 1 }, { kind: 'hit', topic: 's30-care', n: 2 },
    { kind: 'hit', topic: 's30m-care-u30', n: 1 }, { kind: 'hit', topic: 'save', n: 9 }, { kind: 'miss', topic: '-', n: 4 }];
  const L = HS.dayLines(before, after, '2026-12');
  t('前後の差から役割ごとの1行（増えた分だけ・探した回数は入れない）', JSON.stringify(L) === JSON.stringify(['2026-12｜介護職｜最後まで：見た｜時間：20〜30分｜分からなかった：3番・スマートフォン 2回、5番・スマートフォン 1回']), L);
  t('増えていなければ空・形の違う年月や読めない回数は null', HS.dayLines(after, after, '2026-12').length === 0 && HS.dayLines(before, after, '2026-13') === null && HS.dayLines(null, after, '2026-12') === null);
  const L2 = HS.dayLines([], [{ kind: 'hit', topic: 's30q-nurse-2-tablet', n: 1 }], '2026-12');
  t('最後まで見ていない・時間の記録が無い時もそう書く', L2[0] === '2026-12｜看護職｜最後まで：見ていない｜時間：記録なし｜分からなかった：2番・タブレット 1回', L2);
  t('1行には名前・日・時刻を入れない（年月の後に日の数字・時刻の形が無い）', L.concat(L2).every((x) => !/\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}|\d+時/.test(x)));
  const back = HS.parseDayLine(L[0]);
  t('1行から「ここで分からなかった」の回数を読み戻す（年月・役割も）', back && back.ym === '2026-12' && back.r === 'care' &&
    JSON.stringify(back.rows) === JSON.stringify([{ kind: 'hit', topic: 's30q-care-3-phone', n: 2 }, { kind: 'hit', topic: 's30q-care-5-phone', n: 1 }]), back);
  t('「0件」の1行は空の回数・形の違う1行は null', JSON.stringify(HS.parseDayLine('2026-12｜事務所｜最後まで：見た｜時間：10分未満｜分からなかった：0件').rows) === '[]' &&
    HS.parseDayLine('2026-12｜介護職｜最後まで：見た｜時間：20〜30分｜分からなかった：3番 2回') === null && HS.parseDayLine('<b>x</b>') === null && HS.parseDayLine('2026-12｜甲乙｜最後まで：見た｜時間：x｜分からなかった：0件') === null);
  const H0 = REAL;
  const H1 = M.logLine(H0, L[0]);
  t('一覧へ足す: 「まだありません。」を外して1行を足し、ほかの所は変えない', H1 && /<li>2026-12｜介護職｜最後まで：見た/.test(H1) && !/<li class="muted">まだありません。<\/li>/.test(H1.slice(H1.indexOf('id="ops-log"'), H1.indexOf('</ul>', H1.indexOf('id="ops-log"')))) &&
    H1.slice(0, H1.indexOf('<ul id="ops-log"')) === H0.slice(0, H0.indexOf('<ul id="ops-log"')) && H1.slice(H1.indexOf('</ul>', H1.indexOf('id="ops-log"'))) === H0.slice(H0.indexOf('</ul>', H0.indexOf('id="ops-log"'))));
  t('メモ・名前・日・時刻を足した1行は形が違うとして受けない（反証レビュー 2026-12-15）', HS.parseDayLine('2026-12｜介護職｜最後まで：見た（備考あり）｜時間：12月15日 10時05分｜分からなかった：0件') === null &&
    HS.parseDayLine('2026-12｜介護職｜最後まで：見た｜時間：20〜30分（メモ）｜分からなかった：0件') === null && M.logLine(H0, '2026-12｜介護職｜最後まで：見た（備考あり）｜時間：記録なし｜分からなかった：0件') === null &&
    HS.parseDayLine('2026-12｜介護職｜最後まで：見た（2人）｜時間：20〜30分 2人・60分以上｜分からなかった：0件') !== null);
  t('一覧へ足す: 同じ形の1行も人ごとに足す（2人目が消えない）・2行目は1行目の後・形の違う1行は足さない（null）', (M.logLine(H1, L[0]).split(L[0]).length - 1) === 2 &&
    (() => { const H2 = M.logLine(H1, L2[0]); return H2.indexOf(L[0]) < H2.indexOf(L2[0]); })() && M.logLine(H0, '<script>x</script>') === null);
  const dl = M.draftOf(back.rows, back.ym, real, true);
  t('1行から書き直しの下書きを作る（上位は押された数の多い手順から）', dl && /# 使い方「最初の30分で覚える5つ」の書き直しの下書き（2026-12）/.test(dl.md) && dl.md.indexOf('介護職の3番目') > 0 && dl.md.indexOf('介護職の3番目') < dl.md.indexOf('介護職の5番目') &&
    /通してもらった日の1行/.test(dl.md) && !/毎月1日に前の月の分を数えるので/.test(dl.md), dl && dl.md.slice(0, 300));
  t('「0件」の1行からは0件の下書き', (() => { const z = M.draftOf([], '2026-12', real); return z && /0件/.test(z.md); })());

  console.log('\n— G. 1人目と2人目の比べ —');
  {
    const A = '2026-12｜介護職｜最後まで：見た｜時間：20〜30分｜分からなかった：2番・スマートフォン 1回、3番・スマートフォン 2回';
    const B = '2027-01｜介護職｜最後まで：見た｜時間：10〜20分｜分からなかった：3番・スマートフォン 1回';
    const C = '2027-01｜看護職｜最後まで：見ていない｜時間：記録なし｜分からなかった：0件';
    t('本物の頁に比べる箱があり、はじめは「まだありません」', /<div id="ops-cmp"[^>]*>\s*<p class="muted">まだありません/.test(REAL) && REAL.indexOf('<!-- /ops-cmp -->') > REAL.indexOf('<ul id="ops-log"'));
    t('1人目の1行を読む（回数・手順・時間の区切り）', (() => { const p = M.personOf(A); return p && !p.multi && p.total === 3 && p.steps[2] === 1 && p.steps[3] === 2 && p.time === '20〜30分' && p.done; })());
    t('増減の文: 回数が減った・時間が短くなった', M.diffText(M.personOf(A), M.personOf(B)) === '分からなかった 3回→1回（2回減った）・時間 20〜30分→10〜20分（短くなった）');
    t('増減の文: 増えた・長くなった・最後まで見なかった・時間を比べられない', M.diffText(M.personOf(B), M.personOf(A)) === '分からなかった 1回→3回（2回増えた）・時間 10〜20分→20〜30分（長くなった）' &&
      M.diffText(M.personOf(A), M.personOf('2027-01｜介護職｜最後まで：見ていない｜時間：記録なし｜分からなかった：0件')) === '分からなかった 3回→0回（3回減った）・時間 20〜30分→記録なし（比べられない）・最後まで見ていない（1人目は見た）');
    let H = M.renderCmp(M.logLine(M.logLine(M.logLine(REAL, A), C), B));
    const box = H.slice(H.indexOf('<div id="ops-cmp"'), H.indexOf('<!-- /ops-cmp -->'));
    t('表: 介護職の1人目・2人目だけ（看護職は1行なので出さない）', (box.match(/<tr><th scope="row">/g) || []).length === 2 && /介護職・1人目/.test(box) && /介護職・2人目/.test(box) && !/看護職/.test(box), box);
    t('表に日・時刻の形が入らない', !/\d{1,2}:\d{2}|\d{1,2}時|\d{4}-\d{2}-\d{2}/.test(box));
    t('作り直しても箱の外は変えない（2回作っても同じ）', M.renderCmp(H) === H && H.slice(0, H.indexOf('<div id="ops-cmp"')) === M.logLine(M.logLine(M.logLine(REAL, A), C), B).slice(0, H.indexOf('<div id="ops-cmp"')));
    t('2人分の1行は比べず断りに数を出す・箱の無い頁は null', /2人分以上が1行に入った 1行/.test(M.cmpHtml([A, '2027-01｜介護職｜最後まで：見た（2人）｜時間：10〜20分 2人｜分からなかった：0件'])) && M.renderCmp('<p>x</p>') === null);
    t('形の違う行は比べず断りに数を出す（反証レビュー 2026-12-19）', /形の違う 1行/.test(M.cmpHtml([A, B, '2027-01｜介護職｜最後まで：見た｜時間：記録なし｜分からなかった：0件（メモ）'])) && (M.cmpHtml([A, B, 'x']).match(/<tr><th scope="row">/g) || []).length === 2);
    t('一覧の文字は頁の形（&amp; など）から戻して読む', M.logLinesOf(M.logLine(REAL, A)).join() === A);
  }

  const GI = read('.gitignore');
  t('道具と試験が公開の許可リストにある', /\n!\/check\/help-rewrite\.mjs\n/.test(GI) && /\n!\/check\/unit\n/.test(GI) && /\n!\/check\/help_first30_demo_e2e\.mjs\n/.test(GI));

  console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
