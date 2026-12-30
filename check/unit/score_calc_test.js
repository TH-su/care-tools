/* 画面ごとの商用の点の採点（check/score-calc.mjs）の試験（2026-11-12 新設・代表者の決定 2026-11-12 案1）
   実行: node check/unit/score_calc_test.js
   守ること: 項目ごとの合否（合格・一部・不合格・対象外・未測定）・対象外と未測定は点から外して比例で直す・
            段階点の境目・危ない値（<script> 混じりの文字・閉じていない札・巨大な文字）でも例外を出さない
   ★実画面の点やしきい値はここで確かめない（採点は知らせであって門ではない）。HTML はすべて架空の小さい見本。出力に console を使わない。 */
'use strict';
const path = require('path');
const { pathToFileURL } = require('url');

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }

/* 架空の画面の見本 */
const GOOD = [
  '<!doctype html><html lang="ja" data-su-theme><head>',
  '<script src="su-errors.js?v=2026-01-01"></script>',
  '<style>:root{--a:#123456;--b:#abcdef}@media (max-width:700px){button{min-height:44px}}</style>',
  '</head><body><header class="hdr"><a href="index.html">メニューへ戻る</a></header>',
  '<label for="kakuu1">架空の欄</label><input id="kakuu1"><input aria-label="架空の欄2"><label>架空<select></select></label>',
  '<script src="su-net.js" defer></script><script src="su-report.js" defer></script><script src="su-resident-hop.js" defer></script>',
  '<script>window.addEventListener("beforeunload",function(){});</script>',
  '</body></html>',
].join('\n');

const BAD = [
  '<!doctype html><html lang="ja"><head><style>.x{color:#111}.y{color:#222}</style></head><body>',
  '<div class="title">架空</div><input id="kakuu2"><textarea></textarea>',
  '<script src="big-kakuu.js"></script>',
  '<script>',
  'try{}catch(e){ el.textContent = e.message; }',
  'try{}catch(err){ box.innerHTML = "失敗:" + err.message; }',
  'alert("架空1"); alert("架空2"); confirm("架空3"); prompt("架空4"); window.alert("架空5"); alert("架空6");',
  '</script></body></html>',
].join('\n');

function item(r, id) {
  for (const ax of Object.values(r.axes)) { const x = ax.items.find((y) => y.id === id); if (x) return x; }
  return null;
}

async function main() {
  const C = await import(pathToFileURL(path.join(__dirname, '..', 'score-calc.mjs')).href);
  const DYN_OK = { overflowPx: 0, pageErrors: 0, loadMs: 300 };

  group('1. よい架空の画面は全項目合格・100点');
  {
    const r = C.scorePage('kakuu-good.html', GOOD, { dynamic: DYN_OK, sizes: {} });
    const bad = C.ITEMS.map((it) => [it.id, item(r, it.id).status]).filter(([id, s]) => s !== '合格' && s !== '対象外');
    t('合格か対象外だけ', bad.length === 0, bad);
    t('合計 100', r.total === 100, r.total);
    t('5つの軸がそろう', C.AXES.every((a) => r.axes[a.id] && r.axes[a.id].score === 20));
    t('入居者の行き来の帯は入居者を開く画面にだけ課す（ほかは対象外）', item(r, 'hop').status === '対象外');
    const r2 = C.scorePage('facesheet.html', GOOD, { dynamic: DYN_OK });
    t('入居者を開く画面で su-resident-hop.js を読めば合格', item(r2, 'hop').status === '合格');
    t('入居者マスタには課さない（別タブのまま）', item(C.scorePage('resident-master.html', GOOD), 'hop').status === '対象外');
    t('label: for・aria-label・包む形を数える（3/3）', item(r, 'label').detail === '3/3');
  }

  group('2. よくない架空の画面');
  {
    const r = C.scorePage('kakuu-bad.html', BAD, { dynamic: { overflowPx: 12, pageErrors: 3, loadMs: 9000 } });
    t('help: メニュー以外で使い方への直のリンクが無い時は対象外（メニューへ戻る道と2回数えない）', item(r, 'help').status === '対象外', item(r, 'help'));
    for (const id of ['menu', 'net', 'errors', 'leave', 'theme', 'tap44', 'label', 'report', 'hdr', 'pgerr', 'ovf375', 'load'])
      t(id + ' は不合格', item(r, id).status === '不合格', item(r, id));
    t('英語の例外文 2件 → 一部（2/3）', item(r, 'engmsg').detail === '2件' && item(r, 'engmsg').frac === 0.667, item(r, 'engmsg'));
    t('止めて知らせる窓 6件 → 一部', item(r, 'dialog').detail === '6件' && item(r, 'dialog').status === '一部', item(r, 'dialog'));
    t('部品の大きさを渡さない時は同期の部品を全部数える（1本）', item(r, 'sync').detail === '1本');
    t('大きさが境目より小さい同期の部品は数えない', item(C.scorePage('x.html', BAD, { sizes: { 'big-kakuu.js': 1000 } }), 'sync').detail === '0本');
    t('大きさが境目以上の同期の部品は数える', item(C.scorePage('x.html', BAD, { sizes: { 'big-kakuu.js': C.SYNC_BIG_BYTES } }), 'sync').detail === '1本');
    // 画面のための部品で、同じ住所の先読みの指示がある物は数えない（代表者の決定 2026-12-12）
    {
      const B = C.SYNC_BIG_BYTES;
      const pg = (head, body) => '<html><head>' + head + '</head><body>' + body + '</body></html>';
      const own3 = '<script src="kakuu-list.js?v=1"></script><script src="kakuu-detail.js?v=1"></script><script src="kakuu-print.js?v=1"></script>';
      const sz = { 'kakuu-list.js': B, 'kakuu-detail.js': B, 'kakuu-print.js': B, 'su-kakuu.js': B, 'chart-kakuu.js': B };
      const preAll = ['kakuu-list.js?v=1', 'kakuu-detail.js?v=1', 'kakuu-print.js?v=1'].map((h) => '<link rel="preload" as="script" href="' + h + '">').join('');
      t('先読みの無い画面の部品3本は数える', item(C.scorePage('kakuu.html', pg('', own3), { sizes: sz }), 'sync').detail === '3本');
      const r3 = item(C.scorePage('kakuu.html', pg(preAll, own3), { sizes: sz }), 'sync');
      t('先読みに載せた画面の部品3本は数えない', r3.detail === '0本（先読みに載せた画面の部品3本は数えない）' && r3.status === '合格', r3);
      t('版（?v=）が違う先読みでは数える', item(C.scorePage('kakuu.html', pg(preAll.replace('kakuu-print.js?v=1', 'kakuu-print.js?v=2'), own3), { sizes: sz }), 'sync').detail.startsWith('1本'));
      t('コメントの中の先読みでは数える', item(C.scorePage('kakuu.html', pg('<!-- ' + preAll + ' -->', own3), { sizes: sz }), 'sync').detail === '3本');
      t('as が script でない先読みでは数える', item(C.scorePage('kakuu.html', pg(preAll.replace(/as="script"/g, 'as="style"'), own3), { sizes: sz }), 'sync').detail === '3本');
      const others = '<script src="su-kakuu.js?v=1"></script><script src="chart-kakuu.js?v=1"></script>';
      const preOthers = '<link rel="preload" as="script" href="su-kakuu.js?v=1"><link rel="preload" as="script" href="chart-kakuu.js?v=1">';
      t('共通部品・外の部品の同梱物は先読みがあっても数える', item(C.scorePage('kakuu.html', pg(preOthers, others), { sizes: sz }), 'sync').detail === '2本');
      t('ほかの画面の部品は先読みがあっても数える', item(C.scorePage('other.html', pg(preAll, own3), { sizes: sz }), 'sync').detail === '3本');
    }
    t('合計は 0〜100 の間', r.total >= 0 && r.total < 50, r.total);
  }

  group('3. 対象外・未測定は点から外して比例で直す');
  {
    const r = C.scorePage('kakuu-good.html', GOOD, { sizes: {} });   // 動的なし
    t('動的の3項目は未測定', ['pgerr', 'ovf375', 'load'].every((id) => item(r, id).status === '未測定' && item(r, id).frac === null));
    t('未測定でも満点のまま（0点にしない）', r.total === 100, r.total);
    const half = C.scorePage('kakuu-good.html', GOOD, { sizes: {}, dynamic: { overflowPx: 0, pageErrors: 0, loadMs: 99999 } });
    t('速い: 読み込みが遅い時は (0+1+1)/3 × 20', Math.abs(half.axes.fast.score - 13.3) < 0.05, half.axes.fast.score);
    t('型を当てないと決めた画面は対象外', item(C.scorePage('work-schedule.html', BAD), 'theme').status === '対象外');
    t('不具合を報告を置かないと決めた画面は対象外', item(C.scorePage('login.html', BAD), 'report').status === '対象外');
    t('メニューそのものは「戻る」が対象外・使い方へのリンクを課す', item(C.scorePage('index.html', BAD), 'menu').status === '対象外'
      && item(C.scorePage('index.html', BAD), 'help').status === '不合格'
      && item(C.scorePage('index.html', BAD + '<a href="help.html">使い方</a>'), 'help').status === '合格');
    const noInput = '<html><body><p>架空の読むだけの画面</p></body></html>';
    t('入力欄が無い画面は閉じる前の確かめ・入力欄の名前が対象外', item(C.scorePage('k.html', noInput), 'leave').status === '対象外' && item(C.scorePage('k.html', noInput), 'label').status === '対象外');
    t('軸の項目が全部外れても合計は数になる', typeof C.scorePage('k.html', noInput).total === 'number');
    {
      /* 1つの軸の項目を全部「対象外」にした結果を直接まとめる（軸の点は null・合計は残りの軸だけで比例） */
      const rr = {};
      for (const it of C.ITEMS) rr[it.id] = it.axis === C.AXES[0].id ? { status: '対象外', detail: '' } : { frac: 1, detail: '' };
      const s = C.summarize('k.html', rr);
      t('軸ごと外れた軸は点が null・数えた軸は4つ・合計100', s.axes[C.AXES[0].id].score === null && s.measuredAxes === C.AXES.length - 1 && s.total === 100, s);
      const all = {};
      for (const it of C.ITEMS) all[it.id] = { status: '対象外', detail: '' };
      t('全部の軸が外れた時は合計 null（0点にしない）', C.summarize('k.html', all).total === null);
      const half = {};
      for (const it of C.ITEMS) half[it.id] = it.axis === C.AXES[0].id ? { status: '未測定', detail: '' } : { frac: 0.5, detail: '' };
      t('未測定の軸を除いて比例で出す（残り全部半分→50）', C.summarize('k.html', half).total === 50);
    }
    t('端末の登録の画面には不具合を報告のボタンを課す', item(C.scorePage('enroll.html', BAD), 'report').status === '不合格');
  }

  group('4. 段階点の境目');
  {
    t('英語の例外文: 0件=1・2件=2/3・5件=1/3・6件=0', [0, 2, 5, 6].map((n) => {
      const js = Array.from({ length: n }, () => 'x.textContent = e.message;').join('\n');
      return item(C.scorePage('k.html', '<script>' + js + '</script>'), 'engmsg').frac;
    }).join(',') === '1,0.667,0.333,0');
    t('英語の直書き（Failed to fetch）を画面へ出す形も数える', C.countEnglishErrorExposure("el.innerHTML = 'Failed to fetch';") === 1);
    t('記録に回すだけ（出す先が無い）は数えない', C.countEnglishErrorExposure('note(e.message);') === 0);
    t('16進色: 色の名前の定義は数えない', C.countHexColors(':root{--a:#fff;--b:#000000}.x{color:var(--a)}', [], '') === 0);
    t('16進色: 直書きと style 属性と JS の色の指定を数える', C.countHexColors('.x{color:#fff}', ['background:#000'], 'el.style.color = "#123456";') === 3);
    t('16進色: JS の id の文字（"#kakuu"）は数えない', C.countHexColors('', [], 'document.querySelector("#kakuu")') === 0);
    t('窓: 自前の関数 confirm( の定義と SU.confirm( は数えない', C.countDialogs('function confirm(m){} SU.confirm("x"); confirm("y");') === 1);
    t('44px: 狭い幅の塊の中なら合格', C.hasNarrow44('@media screen and (max-width: 899px){.b{min-height:44px}}'));
    t('44px: PC の幅だけの塊は不合格', !C.hasNarrow44('@media (min-width: 900px){.b{min-height:44px}}'));
    t('44px: 印刷だけの塊は不合格', !C.hasNarrow44('@media print{.b{min-height:44px}}'));
    t('44px: どの幅でも効く素の指定は合格', C.hasNarrow44('.b{min-height:44px}'));
    t('44px: 144px・44pxx は数えない', !C.hasNarrow44('.b{min-height:144px}') && !C.hasNarrow44('.b{width:44pxx}'));
    t('44px: 入れ子の塊（screen の中の max-width）', C.hasNarrow44('@media screen{@media (max-width:600px){.b{height:44px}}}'));
    t('44px: コメントの中は数えない', !C.hasNarrow44('/* .b{min-height:44px} */'));
    t('44px: 押す所の大きさでない宣言（width・padding）は数えない', !C.hasNarrow44('.c{width:44px}') && !C.hasNarrow44('@media (max-width:600px){.c{padding:0 44px}}'));
    t('44px: 押す所の大きさの名前の定義（--tap-min）は数える', C.hasNarrow44(':root{--tap-min: 44px}'));
    t('HTML の大きさ: 151KB は一部', item(C.scorePage('k.html', 'a'.repeat(151 * 1024)), 'size').status === '一部');
  }

  group('5. 危ない値でも落ちない');
  {
    const nasty = [
      '<script>var s = "<\\/script><script>alert(1)<\\/script>"; el.innerHTML = "<img src=x onerror=alert(1)>";</script>',
      '<input value="</label><label>" aria-label="">', '<div class="hdr', '<style>@media (max-width:1px){{{{', '<!-- 閉じていない',
      '<script>/* 閉じていない', '\u0000￿\uD800', '<a href="index.html', '<html data-su-theme="<script>">',
    ];
    let threw = null;
    for (const h of nasty) { try { const r = C.scorePage('<b>架空</b>.html', h, { dynamic: { overflowPx: 'x', pageErrors: NaN, loadMs: -1 } }); if (r.total != null && !(r.total >= 0 && r.total <= 100)) threw = 'range'; } catch (e) { threw = String(e && e.message); } }
    t('危ない値の HTML でも例外を出さず点は 0〜100', threw === null, threw);
    for (const v of [null, undefined, 123, {}, []]) { try { C.scorePage(v, v, v); } catch (e) { threw = String(e && e.message); } }
    t('null・undefined・数・オブジェクトでも例外を出さない', threw === null, threw);
    t('数でない動的の値は未測定', item(C.scorePage('k.html', GOOD, { dynamic: { overflowPx: 'x', loadMs: NaN } }), 'ovf375').status === '未測定');
    const big = '<div>' + '<input>'.repeat(20000) + '</div>' + '<script>' + 'x.textContent=e.message;'.repeat(20000) + '</script>';
    const t0 = Date.now(); const rb = C.scorePage('k.html', big); const ms = Date.now() - t0;
    t('大きな画面でも数秒で終わる', ms < 5000 && rb.total != null, ms);
    const r = C.scorePage('k.html', '<script>throw new Error("架空")</script><div>' + '<'.repeat(1000) + '</div>');
    t('detail に画面のソースの断片を入れない（件数・割合・決まった語だけ）', JSON.stringify(r).indexOf('架空') < 0);
  }

  group('6. 同じサイトの部品の一覧');
  {
    const a = C.localAssets('<link rel="stylesheet" href="su-theme.css?v=1"><link rel="icon" href="x.png"><script src="su-errors.js?v=2"></script><script src="https://example.invalid/x.js"></script>');
    t('CSS と JS の名前だけ・外の住所は除く', a.css.join() === 'su-theme.css' && a.scripts.join() === 'su-errors.js', a);
    t('読み込む CSS の 44px も数える', item(C.scorePage('k.html', '<html><body></body></html>', { css: { 'su-theme.css': '@media (max-width:899px){a{min-height:44px}}' } }), 'tap44').status === '合格');
  }

  group('7. 閉じる前の確かめは、その画面のための部品の中も見る（2026-11-12 直し）');
  {
    const page = '<html><body><input id="kakuu3" aria-label="架空"><script src="su-errors.js"></script><script src="kakuu-page.js"></script></body></html>';
    const leave = (name, scripts) => item(C.scorePage(name, page, { scripts }), 'leave').status;
    t('画面名.js の中の beforeunload で合格', leave('kakuu-page.html', { 'kakuu-page.js': 'window.addEventListener("beforeunload",function(){});' }) === '合格');
    t('画面名-○○.js の中の beforeunload でも合格', leave('kakuu-page.html', { 'kakuu-page-sub.js': 'window.onbeforeunload = function(){ return "x"; };' }) === '合格');
    t('外の部品の confirm の語（保存・消え・変更など）では あり にならない', ['保存', '破棄', '変更', '閉じ', '消え'].every((w) =>
      leave('kakuu-page.html', { 'kakuu-page.js': 'if(!confirm("架空の記録を' + w + 'ますか")) return;', 'kakuu-page-sub.js': 'confirm("架空の書き出しをこの端末に' + w + '");' }) === '不合格'));
    t('画面の中のスクリプトの confirm の語は今までどおり合格', item(C.scorePage('kakuu-page.html', page.replace('</body>', '<script>if(!confirm("保存していない変更があります")) return;</script></body>'), { scripts: {} }), 'leave').status === '合格');
    t('部品を渡さない時は今までどおり不合格', leave('kakuu-page.html', undefined) === '不合格');
    t('共通部品 su-*.js の中の beforeunload は数えない（どの画面も合格になるため）', leave('kakuu-page.html', { 'su-errors.js': 'addEventListener("beforeunload",f)' }) === '不合格');
    t('画面名が su- で始まっても共通部品は数えない', leave('su-kakuu.html', { 'su-kakuu.js': 'addEventListener("beforeunload",f)' }) === '不合格');
    t('ほかの画面の部品（借りた部品）は数えない', leave('kakuu-page.html', { 'kakuu-other-calc.js': 'addEventListener("beforeunload",f)' }) === '不合格');
    t('名前の頭が同じだけの部品（「-」の境目が無い）は数えない', leave('kakuu-page.html', { 'kakuu-pagex.js': 'addEventListener("beforeunload",f)' }) === '不合格');
    t('部品のコメントの中の beforeunload は数えない', leave('kakuu-page.html', { 'kakuu-page.js': '/* beforeunload は使わない */\n// beforeunload\nvar a=1;' }) === '不合格');
    t('入力欄が無い画面は部品に確かめがあっても対象外のまま', item(C.scorePage('kakuu-page.html', '<html><body><p>架空</p></body></html>', { scripts: { 'kakuu-page.js': 'addEventListener("beforeunload",f)' } }), 'leave').status === '対象外');
    t('isOwnScript: 画面名.js・画面名-○○.js（?v= つき・フォルダつき）だけ', C.isOwnScript('a-b.html', 'a-b.js') && C.isOwnScript('a-b.html', './a-b-c.js?v=2026-01-01')
      && !C.isOwnScript('a-b.html', 'a-bc.js') && !C.isOwnScript('a-b.html', 'su-a-b.js') && !C.isOwnScript('a-b.html', 'a-b.css') && !C.isOwnScript('', 'a.js'));
    /* 2026-12-13: 画面の頭の <style> をその画面の CSS へ一字一句そのまま移しても、16進色の数が見かけだけ動かない */
    t('isOwnCss: 画面名.css・画面名-○○.css（?v= つき）だけ。共通の su-*.css・ほかの画面の CSS・.js は入れない', C.isOwnCss('a-b.html', 'a-b.css?v=2026-12-13') && C.isOwnCss('a-b.html', 'a-b-print.css')
      && !C.isOwnCss('a-b.html', 'a-bc.css') && !C.isOwnCss('a-b.html', 'su-theme.css') && !C.isOwnCss('a-b.html', 'a-b.js') && !C.isOwnCss('', 'a.css'));
    const styled = '<html><head><style>.x{color:#123456}.y{background:#abcdef}</style></head><body><p>架空</p></body></html>';
    const moved = '<html><head><link rel="stylesheet" href="kakuu-page.css?v=1"></head><body><p>架空</p></body></html>';
    const hx = (html, css) => item(C.scorePage('kakuu-page.html', html, { css }), 'hex').detail;
    t('16進色: 画面の <style> を画面の CSS へ移しても同じ数', hx(styled, {}) === '2件' && hx(moved, { 'kakuu-page.css': '.x{color:#123456}.y{background:#abcdef}' }) === '2件', [hx(styled, {}), hx(moved, { 'kakuu-page.css': '.x{color:#123456}.y{background:#abcdef}' })]);
    t('16進色: 共通の CSS（su-*.css）の中は今までどおり数えない', hx(moved, { 'su-theme.css': '.x{color:#123456}' }) === '0件');
  }

  group('8. 英語の例外文: 出していない・日本語と確かめられる所は数えず、本物の英語は数える（2026-11-12 直し）');
  {
    const n = (js) => C.countEnglishErrorExposure(js);
    /* 直る場面 */
    t('比べているだけ（包んだ形・===）は数えない', n("box.innerHTML='<div>'+esc(String((e&&e.message)||'')==='架空の印'?'見つかりませんでした':words(e))+'</div>'") === 0);
    t('比べているだけ（!==・==・!=・前に置く形）は数えない', n("el.textContent = e.message !== 'x' ? '失敗しました' : '見つかりません'") === 0
      && n("el.textContent = (err.message == 'x') ? 'あ' : 'い'") === 0 && n("alert('x' != e.message ? '失敗' : '済み')") === 0 && n("alert('x' === String(e) ? 'あ' : 'い')") === 0);
    const jaMark = "function f(){var _k=new Error('架空のデータなし');_k.kakuuMark=true;throw _k}\n";
    t('日本語の直書きの Error にだけ付く印の真の側の message は数えない', n(jaMark + "box.innerHTML='失敗: '+esc(e&&e.kakuuMark?String(e.message||''):words(e))") === 0);
    /* 直した後も数える場面 */
    t('そのまま出す（textContent = e.message）は数える', n('el.textContent = e.message;') === 1);
    t('比べた後にそのまま出す（偽の側で e.message）は数える', n("el.textContent = e.message === 'x' ? '済み' : e.message") === 1);
    t('String(e && e.message || e) のように包んで出すのは数える', n("out.innerHTML = '数えられませんでした（' + esc(String(e && e.message || e)) + '）'") === 1);
    t('印の偽の側の message は数える', n(jaMark + "box.innerHTML = e.kakuuMark ? '見つかりません' : e.message") === 1);
    t('印が受け口の答えで付く（= true でない）なら数える', n("var _k=new Error('架空のデータなし');_k.kakuuMark=true;\nx.kakuuMark = json.ok;\nalert(e.kakuuMark ? e.message : '失敗')") === 1);
    t('印を付けた Error が日本語の直書きでない（受け口の文）なら数える', n("var _k=new Error(json.error);_k.kakuuMark=true;\nalert(e.kakuuMark ? e.message : '失敗')") === 1);
    t('印を付けた Error が英字まじりなら数える', n("var _k=new Error('not found');_k.kakuuMark=true;\nalert(e.kakuuMark ? e.message : '失敗')") === 1);
    t('印を {印: …}・{印}・[\'印\'] でも付けていれば数える', n(jaMark + "throw Object.assign(new Error(t), {kakuuMark: true});\nalert(e.kakuuMark ? e.message : '失敗')") === 1
      && n(jaMark + "var kakuuMark=1;throw Object.assign(new Error(t), {kakuuMark});\nalert(e.kakuuMark ? e.message : '失敗')") === 1
      && n(jaMark + "er['kakuuMark']=true;\nalert(e.kakuuMark ? e.message : '失敗')") === 1);
    t('コメントの印だけでは外れない（数える）', item(C.scorePage('k.html', "<script>/* 日本語の文だけを出す */\nalert(e.message);</script>"), 'engmsg').detail === '1件');
    t('印の変数とちがう例外の message は数える', n(jaMark + "alert(e.kakuuMark ? err.message : '失敗')") === 1);
    t('条件が印そのものでない（!印・x || 印・文字 + 印）なら数える', n(jaMark + "alert(!e.kakuuMark ? e.message : '失敗')") === 1
      && n(jaMark + "alert(x || e.kakuuMark ? e.message : '失敗')") === 1 && n(jaMark + "alert('a' + e.kakuuMark ? e.message : '失敗')") === 1
      && n(jaMark + "alert(x && e.kakuuMark ? e.message : '失敗')") === 1);
    t('出す先の括弧の後ろの比較（confirm(… + e.message) === false）は比べているだけではないので数える', n("if (confirm('失敗: ' + e.message) === false) return") === 1
      && n("if (alert(e.message) == null) x()") === 1);
    t('別の比較の右辺の「名前 &&」の後ろの message は数える', n('el.textContent = n === max && e.message') === 1 && n('el.textContent = a === e && e.message') === 1);
    t('包んだ形の比較（(e.message) === ・String(e) !==）は数えない', n("el.textContent = (e.message) === 'x' ? 'あ' : 'い'") === 0 && n("alert(String(e) !== 'x' ? 'あ' : 'い')") === 0);
  }

  group('9. 反証レビューの指摘（2026-11-12）');
  {
    const n = (js) => C.countEnglishErrorExposure(js);
    const jaMark = "function f(){var _k=new Error('架空のデータなし');_k.kakuuMark=true;throw _k}\n";
    const use = "\nbox.innerHTML='失敗: '+esc(e&&e.kakuuMark?String(e.message||''):words(e))";
    t('印を付けた変数の message を書き換える所があれば数える', n("function f(){var _k=new Error('架空のデータなし');_k.kakuuMark=true;_k.message=json.error;throw _k}" + use) === 1
      && n(jaMark + "_k.message += json.error;" + use) === 1);
    t('印の代入に ||= ・??= ・&&= があれば数える', ['||=', '??=', '&&='].every((op) => n(jaMark + 'err2.kakuuMark ' + op + ' json.kakuuMark;' + use) === 1));
    t('印の書き換えが無ければ今までどおり数えない', n(jaMark + use) === 0);
    t("e.message || '' === 'x' は '' と比べているだけなので数える", n("el.textContent = e.message || '' === 'x'") === 1
      && n("el.textContent = String(e.message) || '' === 'x'") === 1);
    t("包んだ括弧の中の ||'' の後ろの比較は今までどおり数えない", n("el.textContent = (e.message || '') === 'x' ? 'あ' : 'い'") === 0);
    const page = '<html><body><input id="kakuu4" aria-label="架空"><script src="kakuu-page.js"></script></body></html>';
    const leave = (scripts, html) => item(C.scorePage('kakuu-page.html', html || page, { scripts }), 'leave').status;
    t('部品の removeEventListener(beforeunload) だけでは あり にならない', leave({ 'kakuu-page.js': 'window.removeEventListener("beforeunload", f);' }) === '不合格');
    t('部品の行の後ろのコメントの中の語（形でない beforeunload）では あり にならない', leave({ 'kakuu-page.js': 'var a = 1; // beforeunload は使わない\nwindow.onbeforeunload_x = 1;' }) === '不合格');
    t('部品の onbeforeunload = は あり', leave({ 'kakuu-page.js': 'window.onbeforeunload = function(){ return "x"; };' }) === '合格');
    t('文字列の中の // は壊さない（後ろの addEventListener を読む）', leave({ 'kakuu-page.js': 'var u = "https://example.invalid/x"; window.addEventListener("beforeunload", f);' }) === '合格');
    t('画面の中のスクリプトも同じ形だけ（removeEventListener だけ・コメントの語は なし）',
      leave(undefined, page.replace('</body>', '<script>window.removeEventListener("beforeunload", f); var b = 2; // beforeunload\n</script></body>')) === '不合格');
  }

  group('11. 2回目の反証レビューの指摘（2026-11-12）');
  {
    const n = (js) => C.countEnglishErrorExposure(js);
    /* 1・2: 画面の中と部品の中は同じコメントの外し方。正規表現の中の // の後ろも消さずに数える */
    const body = 'var re = /^https:\\/\\/x/; alert("架空1"); el.style.color = "#123456"; var s = "a"; // 架空のコメント\nconfirm("架空2"); try{}catch(e){ var t = /\\/\\//; el.textContent = e.message; }\nvar i = document.createElement("input");';
    const inline = '<html><body><p>架空</p><script>' + body + '</script></body></html>';
    const split = '<html><body><p>架空</p><script src="kakuu-page.js"></script></body></html>';
    const ri = C.scorePage('kakuu-page.html', inline);
    const rs = C.scorePage('kakuu-page.html', split, { scripts: { 'kakuu-page.js': body } });
    t('行の後ろの // や正規表現の中の // があっても、移す前と後で件数が同じ（窓・英語の例外文・色・閉じる前の確かめ）',
      ['dialog', 'engmsg', 'hex', 'leave'].every((id) => JSON.stringify(item(ri, id)) === JSON.stringify(item(rs, id))), ['dialog', 'engmsg', 'hex'].map((id) => [item(ri, id).detail, item(rs, id).detail]));
    t('部品の中の正規表現 /^https:\\/\\/…/ の後ろの窓・英語の例外文も数える', item(rs, 'dialog').detail === '2件' && item(rs, 'engmsg').detail === '1件', [item(rs, 'dialog').detail, item(rs, 'engmsg').detail]);
    /* 3: 数える範囲のどこかで message を書き換えるなら、印による除外はしない */
    const jaMark = "function f(){var _k=new Error('架空のデータなし');_k.kakuuMark=true;throw _k}\n";
    const use = "\nbox.innerHTML='失敗: '+esc(e&&e.kakuuMark?String(e.message||''):words(e))";
    t('別の変数の message を書き換える所があっても除外しない', ['other.message = json.error;', 'x.message += "a";', 'x.message ||= t;', 'x.message ??= t;', 'Object.assign(x, { message: t });'].every((w) => n(jaMark + w + use) === 1));
    t('部品の中で message を書き換えていれば、画面の中の印も除外しない', item(C.scorePage('kakuu-page.html', '<script>' + jaMark + use + '</script><script src="kakuu-page.js"></script>', { scripts: { 'kakuu-page.js': 'y.message = json.error;' } }), 'engmsg').detail === '1件');
    t('書き換えが無ければ印は今までどおり除外する', n(jaMark + use) === 0);
    /* 4: onbeforeunload を空にするだけの代入は あり にしない */
    const page = '<html><body><input id="kakuu5" aria-label="架空"><script src="kakuu-page.js"></script></body></html>';
    const leave = (js) => item(C.scorePage('kakuu-page.html', page, { scripts: { 'kakuu-page.js': js } }), 'leave').status;
    t('onbeforeunload = null・undefined・\'\'・"" では あり にしない', ['null;', 'undefined;', "'';", '"";', 'null', 'null\nvar a = 1;'].every((r) => leave('window.onbeforeunload = ' + r) === '不合格'));
    t('onbeforeunload = 関数・nullish でない名前は あり', leave('window.onbeforeunload = function(){};') === '合格' && leave('window.onbeforeunload = nullGuard;') === '合格');
    t('addEventListener (beforeunload の空白の入った形も あり', leave('window.addEventListener ( "beforeunload", f);') === '合格');
  }

  group('10. その画面のための部品の中身も、画面の中と同じに数える（画面から部品へ移しても点が動かない・2026-11-12）');
  {
    const body = 'function a(){ alert("架空1"); confirm("架空2"); prompt("架空3"); }\nfunction b(){ try{}catch(e){ el.textContent = e.message; } }\nel.style.color = "#123456";\nvar box = document.createElement("input");';
    const inline = '<html><body><p>架空</p><script>' + body + '</script></body></html>';
    const split = '<html><body><p>架空</p><script src="kakuu-page.js"></script></body></html>';
    const ri = C.scorePage('kakuu-page.html', inline);
    const rs = C.scorePage('kakuu-page.html', split, { scripts: { 'kakuu-page.js': body } });
    for (const id of ['dialog', 'engmsg', 'hex', 'leave']) t('移す前と移した後で同じ: ' + id, JSON.stringify(item(ri, id)) === JSON.stringify(item(rs, id)), [item(ri, id), item(rs, id)]);
    t('入力欄が部品の JS にだけある画面は対象外にしない', item(rs, 'leave').status === '不合格');
    const rb = C.scorePage('kakuu-page.html', split, { scripts: { 'su-kakuu.js': body, 'kakuu-other.js': body } });
    t('共通部品・借りた部品の中身は数えない', item(rb, 'dialog').detail === '0件' && item(rb, 'engmsg').detail === '0件' && item(rb, 'hex').detail === '0件' && item(rb, 'leave').status === '対象外');
  }

  // 単独で開く画面の表（STANDALONE）: メニューへ戻るリンクと閉じる前の確かめを課さない（2026-12-30 本人指示）。ほかの項目は今までどおり課す
  {
    const fsx = require('fs');
    const root = path.join(__dirname, '..', '..');
    const page = '<html><body><input id="k" aria-label="架空"><script>var a=1;</script></body></html>';
    t('表に無い画面は今までどおり メニュー・閉じる前の確かめとも不合格', item(C.scorePage('kakuu-page.html', page), 'menu').status === '不合格' && item(C.scorePage('kakuu-page.html', page), 'leave').status === '不合格');
    t('表の各行に理由が1行である', C.STANDALONE.length > 0 && C.STANDALONE.every((x) => x.page && x.reason && !/\n/.test(x.reason)));
    for (const x of C.STANDALONE) {
      const r = C.scorePage(x.page, page);
      t(x.page + ' は メニューへ戻るリンク・閉じる前の確かめが対象外', item(r, 'menu').status === '対象外' && item(r, 'leave').status === '対象外' && item(r, 'menu').detail === '単独で開く画面');
      t(x.page + ' でも 通信の切れ目・エラーの記録・共通の型は課す', item(r, 'net').status === '不合格' && item(r, 'errors').status === '不合格' && item(r, 'theme').status === '不合格');
      const html = fsx.readFileSync(path.join(root, x.page), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      t(x.page + ' はメニューへ戻るリンクを持たない（持ったら表から外して採点する）', !/href\s*=\s*["'](?:\.\/index\.html|index\.html|\.\/)(?:[?#][^"']*)?["']/i.test(html));
      t(x.page + ' は採点しない画面・読むだけの画面の表と重ならない', !C.SCORE_EXCLUDE_PAGES.includes(x.page) && !C.LEAVE_READONLY_PAGES.includes(x.page) && x.page !== C.MENU_PAGE);
    }
  }

  // 読むだけの画面の表（LEAVE_READONLY）: 閉じる前の確かめを課さない。表の画面が文字を打つ欄・書き込みを持ったら落とす（2026-12-08）
  {
    const fsx = require('fs');
    const root = path.join(__dirname, '..', '..');
    const page = '<html><body><select id="k"><option>1</option></select><script>var a=1;</script></body></html>';
    t('表に無い画面は今までどおり不合格', item(C.scorePage('kakuu-page.html', page), 'leave').status === '不合格');
    t('表の画面は閉じる前の確かめが対象外', item(C.scorePage('support-overview.html', page), 'leave').status === '対象外'
      && item(C.scorePage('help.html', page), 'leave').status === '対象外'
      && item(C.scorePage('facesheet.html', page), 'leave').status === '対象外');
    t('入力欄が無い画面の理由は変えない', item(C.scorePage('help.html', '<html><body><p>架空</p></body></html>'), 'leave').detail === '入力欄が無い');
    t('表の各行に理由がある', C.LEAVE_READONLY.length > 0 && C.LEAVE_READONLY.every((x) => x.page && x.reason));
    for (const x of C.LEAVE_READONLY) {
      // 見張るのは画面と、画面が実際に <script src> で読む同じサイトの部品（共通部品 su-*.js と外の部品の同梱物は除く・読まない部品は入れない）
      const html = fsx.readFileSync(path.join(root, x.page), 'utf8');
      const srcs = [...html.matchAll(/<script\b[^>]*\ssrc\s*=\s*["']([^"'?#]+)/gi)].map((m) => m[1])
        .filter((f) => !/^(https?:)?\/\//i.test(f) && !/^su-/.test(f) && !/^supabase-js-/.test(f) && fsx.existsSync(path.join(root, f)));
      let src = [html, ...srcs.map((f) => fsx.readFileSync(path.join(root, f), 'utf8'))].join('\n');
      // allowInputs: 端末の設定の窓の文字の欄だけを名指しで外す。名指しした欄が画面に1つずつあることも確かめる（2026-12-12）
      for (const id of (x.allowInputs || [])) {
        const re = new RegExp('<input\\b[^>]*\\sid\\s*=\\s*["\']' + id + '["\'][^>]*>', 'gi');
        t(x.page + ' の外す欄 ' + id + ' が1つだけある', (src.match(re) || []).length === 1);
        src = src.replace(re, '');
      }
      t(x.page + ' は文字を打つ欄（textarea・contenteditable・文字・数・日付の input）を持たない',
        !/<textarea\b|contenteditable|createElement\(\s*['"`](textarea|input)['"`]|<input\b(?![^>]*\stype\s*=\s*["']?(checkbox|radio|search|button|hidden)\b)[^>]*>/i.test(src));
      t(x.page + ' は保存の形（kvPut・put／save の要求・表への書き込み・書く rpc・SU.data の put・SUKv.call）を持たない',
        !/kvPut|["'`]?action["'`]?\s*:\s*["'`](put|save|set|write|upsert|delete|append)["'`]|\.(upsert|insert|update)\(|\.delete\(\s*[){]|\.rpc\(\s*["'`][a-z0-9_]*_(put|note|set|save|add|del|delete|write|upsert)["'`]|SU\.data\.[a-z_]+\.put\(|SUKv\.call\(/i.test(src));
    }
    // 見張りの正規表現そのものが、このリポジトリの書き込みの書き方を捕まえること（逆の試験）
    {
      const W = /kvPut|["'`]?action["'`]?\s*:\s*["'`](put|save|set|write|upsert|delete|append)["'`]|\.(upsert|insert|update)\(|\.delete\(\s*[){]|\.rpc\(\s*["'`][a-z0-9_]*_(put|note|set|save|add|del|delete|write|upsert)["'`]|SU\.data\.[a-z_]+\.put\(|SUKv\.call\(/i;
      const I = /<textarea\b|contenteditable|createElement\(\s*['"`](textarea|input)['"`]|<input\b(?![^>]*\stype\s*=\s*["']?(checkbox|radio|search|button|hidden)\b)[^>]*>/i;
      t('見張りが書き込みの書き方を捕まえる', [".rpc('kakuu_put',{})", 'SU.data.training.put(a)', '{"action":"put"}', 'action: `save`', 'SUKv.call(p)', "sb.from('x').upsert(r)"].every((w) => W.test(w)));
      t('見張りが読むだけの書き方では落ちない', !["SUKv.readRouted(k)", "gasCall({ action: 'get' })", ".rpc('help_counts_get')"].some((w) => W.test(w)));
      // 表への消す処理（引数なし・選択の物だけ）は捕まえ、URL の印・Set・Map の delete（引数あり）では落ちない（2026-12-12）
      t('見張りが表への消す処理を捕まえる', ["sb.from('x').delete()", "sb.from('x').delete( ).eq('id',1)", "sb.from('x').delete({ count: 'exact' })"].every((w) => W.test(w)));
      t('見張りが URL の印・Set・Map の delete では落ちない', !["p.delete('view')", 'pending.delete(k)', 'm.delete(name)'].some((w) => W.test(w)));
      t('見張りが文字の欄を捕まえる', ['<input data-type="hidden" type="text">', '<input type=text>', '<input id="a">', '<textarea>'].every((w) => I.test(w)));
      t('見張りが切り替えの欄では落ちない', !['<input type="checkbox" id="a">', '<INPUT TYPE="search">', '<input id="b" type=radio>'].some((w) => I.test(w)));
    }
  }

  say('\n' + (fail ? '✗' : '✓') + ' 採点の物差し: 成功 ' + pass + '／失敗 ' + fail);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { say('✗ 試験が止まった: ' + String(e && e.message || e)); process.exit(1); });
