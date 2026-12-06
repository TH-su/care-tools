/* 採点しない画面の表（check/score-calc.mjs の SCORE_EXCLUDE）の試験（2026-12-06）
   転送だけのページ（kind 'transfer'）は点を付けない代わりに、ここで「正しい行き先へ移ること」だけを確かめる。
   1. 表の形（ページ・理由・転送の行き先と部品）がそろい、行き先の画面が実在する
   2. 表のどの行（移転の案内も転送も）も中身の無い案内のページ（小さい・業務の部品や入力欄が無い・ほかの場所へ移す）。
      転送の行は、読むスクリプトが転送の部品の1本だけで直書きのスクリプトも無い＝中身のある画面を表に入れて点から隠すことはできない
   3. 転送の部品を偽の location で動かすと、行き先へ replace で移る（#t= は数字の時だけ渡す・ほかの値は捨てる・例外を外に出さない）
   4. 自動で移らない時のリンクも同じ行き先・公開の許可にページと部品がある
   ファイルの文字と小さな偽の location だけを使う（通信・ブラウザ・架空データも使わない）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

(async () => {
  const calc = await import(pathToFileURL(path.join(ROOT, 'check', 'score-calc.mjs')).href);
  const EX = calc.SCORE_EXCLUDE;
  const GI = read('.gitignore');

  console.log('\n— 1. 表の形 —');
  t('表は配列で、1件以上ある', Array.isArray(EX) && EX.length > 0);
  t('どの行もページ・種類・理由を持つ（理由は空でない）', EX.every((x) => /^[a-z0-9-]+\.html$/.test(x.page) && ['moved', 'transfer'].includes(x.kind) && typeof x.reason === 'string' && x.reason.trim().length >= 8));
  t('同じページを2回書かない', new Set(EX.map((x) => x.page)).size === EX.length);
  t('SCORE_EXCLUDE_PAGES は表のページと同じ', JSON.stringify(calc.SCORE_EXCLUDE_PAGES) === JSON.stringify(EX.map((x) => x.page)));
  t('表のページはどれも実在する', EX.every((x) => fs.existsSync(path.join(ROOT, x.page))), EX.filter((x) => !fs.existsSync(path.join(ROOT, x.page))).map((x) => x.page));
  t('メニュー（index.html）は表に入れない', !EX.some((x) => x.page === 'index.html'));

  /* どの行（移転の案内も転送も）も、中身の無い案内のページだけ。中身のある画面を種類を変えて入れても落ちる */
  for (const x of EX.filter((y) => fs.existsSync(path.join(ROOT, y.page)))) {
    const h = read(x.page);
    t(x.page + ' は小さい（4KB 以下）', Buffer.byteLength(h) <= 4096, Buffer.byteLength(h));
    t(x.page + ' は業務の部品（su-*.js）・入力欄・盤面を持たない', !/su-[a-z-]+\.js/.test(h) && !/<(input|select|textarea|form|iframe)\b/i.test(h) && !/id="board"/.test(h));
    t(x.page + ' はほかの場所へ移す（location.replace か meta refresh か転送の部品）',
      /location\.replace\(/.test(h) || /http-equiv="refresh"/i.test(h) || (x.kind === 'transfer' && !!x.script));
  }

  const TR = EX.filter((x) => x.kind === 'transfer');
  t('転送のページが1件以上ある（visit-overview.html）', TR.some((x) => x.page === 'visit-overview.html'));
  t('左右比較の前の URL も転送のページ（overview-compare.html）', TR.some((x) => x.page === 'overview-compare.html'));

  for (const x of TR) {
    console.log('\n— 転送: ' + x.page + ' → ' + x.to + ' —');
    const target = String(x.to || '').split(/[?#]/)[0];
    t('行き先と転送の部品が書いてある', /^[a-z0-9-]+\.html(\?[a-z0-9=&]+)?$/.test(String(x.to || '')) && /^[a-z0-9-]+\.js$/.test(String(x.script || '')));
    t('行き先の画面が実在し、自分自身ではない', target !== x.page && fs.existsSync(path.join(ROOT, target)));
    t('行き先の画面は採点する（表に入っていない）', !EX.some((y) => y.page === target));

    /* 2. 転送だけか */
    const html = read(x.page);
    const srcs = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
    const esc = x.script.replace(/[.]/g, '\\.');
    t('読むスクリプトは転送の部品の1本だけ', srcs.length === 1 && new RegExp('\\bsrc="' + esc + '(\\?v=[^"]+)?"').test(srcs[0][1]), srcs.map((m) => m[1].trim()));
    t('直書きのスクリプトを持たない', srcs.every((m) => !m[2].trim()));

    /* 3. 偽の location で動かす */
    const code = read(x.script);
    const go = (hash) => { let to = null, n = 0; vm.runInNewContext(code, { location: { hash, replace(u) { to = u; n++; } }, String }); return { to, n }; };
    const g0 = go('');
    t('#t= が無い時は行き先へ replace で1回だけ移る', g0.to === x.to && g0.n === 1, g0);
    if (x.passHash) {
      t('#t=数字 は渡す（行き来しても同じ時刻）', go('#t=630').to === x.to + '#t=630');
      t('数字でない・長すぎる・ほかの値は渡さない', ['#t=abc', '#t=12345', '#x=<b>', '#t=6&evil=1', '#t=6#t=7'].every((h) => go(h).to === x.to));
    } else {
      t('行き先は何も受けないので、#以降は1つも渡さない', ['#t=630', '#t=abc', '#x=<b>', '#t=6&evil=1'].every((h) => go(h).to === x.to));
    }
    t('移る先は同じサイトの相対の住所だけ（外のサイト・javascript: へ移らない）', !/^[a-z]+:|^\/\//i.test(g0.to));
    t('location が例外を出しても外に出さない', (() => { try { vm.runInNewContext(code, { location: { get hash() { throw new Error('x'); } }, String }); return true; } catch (e) { return false; } })());

    /* 4. 手で移るリンクと公開の許可 */
    const a = [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
    t('自動で移らない時のリンクが同じ行き先', a.length >= 1 && a.every((h) => h === x.to), a);
    const okGi = (f) => new RegExp('^!/' + f.replace(/[.]/g, '\\.') + '$', 'm').test(GI);
    t('公開の許可にページと転送の部品と行き先の画面がある（行き先が採点の一覧に入る）', okGi(x.page) && okGi(x.script) && okGi(target));
  }

  console.log('\n— 結果 — 合格 ' + pass + '・不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 試験が動かない  → ' + (e && e.message)); process.exit(1); });
