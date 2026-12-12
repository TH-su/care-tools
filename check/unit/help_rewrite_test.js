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
 *     毎月1日・0件 を書く。公開の許可リストに道具と試験がある */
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
  const paras = box.match(/<p[\s>]/g) || [];
  t('見出しが1つ・段は1つだけ', /<h2 id="h-ops">使い方の頁の運用（最初の30分を通してもらう日）<\/h2>/.test(box) && paras.length === 1);
  const P = (/<p id="ops-first30">([\s\S]*?)<\/p>/.exec(box) || [])[1] || '';
  t('次に入る職員1人に最初の30分を通してもらう', /次に入る職員1人/.test(P) && /「最初の30分で覚える5つ」/.test(P) && /30分を目安に1人で通して/.test(P));
  t('事務所が横で見ない', /事務所の人は横で見たり教えたりせず/.test(P));
  t('終わったら押された数を確かめる（メニューを開くと送られる・写しの見比べで前と比べる）', /終わったら/.test(P) && /メニューを一度開いて10秒ほどそのままに/.test(P) && /増えた数と手順を確かめます/.test(P) && /<a href="#h-shadow-check">写しの見比べ<\/a>/.test(P));
  t('名前を書かない・毎月1日・0件', /名前はどこにも書きません/.test(P) && /毎月1日/.test(P) && /「0件」とだけ残します/.test(P));
  t('写しの見比べの節が頁にある（リンク先）', /id="h-shadow-check"/.test(REAL));
  const GI = read('.gitignore');
  t('道具と試験が公開の許可リストにある', /\n!\/check\/help-rewrite\.mjs\n/.test(GI) && /\n!\/check\/unit\n/.test(GI));

  console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
