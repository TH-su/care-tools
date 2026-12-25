/* フェイスシートの「病院・救急隊用」の紙を作る部品（fs-emg.js・fs-emg.css）の置き方の守りの試験（2026-12-21 本人指示）
   実行: node check/unit/fs_emg_page_test.js
   守ること: 読んだ中身は紙の箱とメモリだけ（端末・URL・console に出さない）。画面の文字は textContent だけで組む。
     外部の AI・ほかの通信先を呼ばない（共通 DB の fs_emg_get・fs_emg_log の2つの口だけ）。確かめの窓を通ってから読む。
     遅れて届いた答えは捨てる。刷った後・画面を離れる時・10分で紙を捨てる。紙は画面に出さない。CSS は部品の名前だけで書く。
   ★出力に console を使わない。通しは check/facesheet_emg_e2e.mjs。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 400) : '')); } }
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const JS = read('fs-emg.js'), CALC = read('fs-emg-calc.js'), CSS = read('fs-emg.css'), HTML = read('facesheet.html');
const code = strip(JS), calc = strip(CALC), css = strip(CSS);

say('■ 残さない・出さない');
t('端末に書かない（localStorage は読むだけ・sessionStorage・IndexedDB・cookie を使わない）', !/setItem|removeItem|sessionStorage|indexedDB|document\.cookie/.test(code + calc));
t('console・innerHTML・insertAdjacentHTML・outerHTML・document.write を使わない', !/console\.|innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(code + calc));
t('URL を書き換えない・別の窓を開かない', !/location\.(href|search|hash|assign|replace)|history\.(push|replace)State|window\.open/.test(code + calc));
t('通信は共通 DB の2つの口だけ（fetch・XMLHttpRequest・sendBeacon・GAS・AI の中継を呼ばない）', !/fetch\(|XMLHttpRequest|sendBeacon|script\.google|su-ai|functions\/v1/.test(code + calc)
  && (code.match(/rpc\('([a-z_]+)'/g) || []).sort().join() === "rpc('fs_emg_get',rpc('fs_emg_log'");
t('口へ送るのは番号だけ', (code.match(/rpc\('fs_emg_\w+', \{ p_resident_id: id \}\)/g) || []).length === 2);
t('空の catch で捨てない（記録するか、理由を書く）', !/catch \(e\d?\) \{\s*\}/.test(JS));

say('■ 押してから刷るまで');
const st = code.slice(code.indexOf('function start('), code.indexOf('function decorate('));
t('番号の形→ログインの印→確かめの窓→読む、の順', st.indexOf('C.idOk(id)') > 0 && st.indexOf('C.idOk(id)') < st.indexOf('hasLogin()') && st.indexOf('hasLogin()') < st.indexOf('ask(') && st.indexOf('ask(') < st.indexOf("rpc('fs_emg_get'"));
t('やめた時は読まない', /if \(!yes \|\| !fresh\(\)\) return false;/.test(st));
t('遅れて届いた答えは世代・用途・押した回で捨ててから紙に入れる', /var fresh = function \(\) \{ return my === seq && g === gen\(\) && wasField === field\(\) && at === where\(\); \};/.test(st)
  && st.indexOf("rpc('fs_emg_get'") < st.indexOf('if (!fresh()) return false;', st.indexOf("rpc('fs_emg_get'")) && st.indexOf('if (!fresh()) return false;', st.indexOf("rpc('fs_emg_get'")) < st.indexOf('C.sheet('));
t('答えは頼んだ方の番号と照らす', /C\.sheet\(x\.data, id\)/.test(st));
t('現場の端末では控えの一覧を読まない', /var pre = wasField \? Promise\.resolve\(\[\]\) : rpc\('fs_emg_log'/.test(st));
t('二重に押しても1回', /if \(busy\) \{ say\([^\n]*return Promise\.resolve\(false\); \}/.test(st) && /busy = false;/.test(st));
t('刷った後・画面を離れる時・10分で紙を捨てる', /addEventListener\('afterprint', wipe\)/.test(code) && /addEventListener\('pagehide', wipe\)/.test(code) && /setTimeout\(wipe, KEEP_MS\)/.test(code) && /KEEP_MS = 10 \* 60 \* 1000/.test(code));
t('この部品が始めた1回だけ紙を出し、それ以外の印刷が始まる時は先に紙を捨てる（印刷の前の出来事を先取りで受ける）',
  /addEventListener\('beforeprint', function \(ev\) \{\s*if \(live && live\.armed && live\.gen === gen\(\) && live\.at === where\(\)\) \{ live\.armed = false;[^\n]*stopImmediatePropagation[^\n]*\n\s*if \(live \|\| [^\n]*\) wipe\(\);\s*\}, true\);/.test(code));
t('afterprint が来ない端末の保険（印刷の見た目から戻った時・ほかの所を押した時）がある', /matchMedia\('print'\)/.test(code) && /if \(e\.matches\) \{ seen = true; return; \} if \(!seen\) return;/.test(code) && /addEventListener\('click', function \(\) \{ if \(stale\(\)\) wipe\(\); \}, true\)/.test(code));
t('答えを待つのは20秒まで・待つ間の押し直しは知らせる', /RPC_MS = 20000/.test(code) && /Promise\.race\(/.test(code) && /if \(busy\) \{ say\(/.test(code));
t('捨てる時は紙の中身と印を外す', /classList\.remove\('fs-emg-on', 'fs-emg-measure'\)/.test(code) && /p\.textContent = '';/.test(code));
t('1枚に収めるのは文字の大きさだけ（zoom・transform を使わない）', !/zoom|transform/.test(code + css) && /--fe-fs/.test(code) && /var\(--fe-fs/.test(css));

say('■ 置き方');
t('一覧のボタンは現場の端末だけ・事務所では外す', /var on = field\(\);/.test(code) && /if \(!on\) \{ if \(wrap\)/.test(code));
t('ボタンは札（button）の外に置き、押しても札の動きを起こさない', /wrap\.appendChild\(b\)/.test(code) && /ev\.stopPropagation\(\)/.test(code) && /b\.type = 'button'/.test(code) && /setAttribute\('aria-label'/.test(code));
t('事務所の「渡す相手」は選びを残さず社内用へ戻す', /sel\.value = 'staff';/.test(code) && /if \(field\(\) \|\| !id\) return;/.test(code));
t('純関数が読めない時は何もしない（今までの画面は動く）', /if \(!C \|\| typeof C\.sheet !== 'function'\) return;/.test(code));
{
  const iP = HTML.indexOf('src="facesheet-print.js'), iC = HTML.indexOf('src="fs-emg-calc.js'), iJ = HTML.indexOf('src="fs-emg.js');
  const v = (/src="fs-emg\.js\?v=([^"]+)"/.exec(HTML) || [])[1];
  t('フェイスシートが3つの部品の後に、純関数→画面の部品の順で読む（同じ版）', iP > 0 && iP < iC && iC < iJ && !!v && HTML.indexOf('src="fs-emg-calc.js?v=' + v + '"') > 0 && HTML.indexOf('href="fs-emg.css?v=' + v + '"') > 0);
  t('先読みの版もそろえる', HTML.indexOf('<link rel="preload" as="script" href="fs-emg-calc.js?v=' + v + '">') > 0 && HTML.indexOf('<link rel="preload" as="script" href="fs-emg.js?v=' + v + '">') > 0);
  t('「渡す相手」の4つ目に「病院・救急隊用」', /<option value="family">ご家族用<\/option><option value="emg">病院・救急隊用<\/option><\/select>/.test(HTML));
  t('3つの部品（一覧・詳細・印刷）は病院・救急隊用を知らない（変えていない）', ['facesheet-list.js', 'facesheet-detail.js', 'facesheet-print.js', 'fs-aud-calc.js'].every((f) => !/fs-emg|FsEmg|fs_emg|救急隊/.test(read(f))));
  const gi = read('.gitignore');
  t('公開するファイルに入っている（.gitignore）', ['fs-emg-calc.js', 'fs-emg.js', 'fs-emg.css', 'su-fsemg-badge.js', 'check/facesheet_emg_e2e.mjs'].every((f) => gi.split('\n').indexOf('!/' + f) >= 0));
}

say('■ 紙の見た目（fs-emg.css）');
{
  const sels = css.replace(/@media[^{]*\{/g, '').split('}').map((b) => b.split('{')[0].trim()).filter(Boolean).join(',').split(',').map((x) => x.trim()).filter(Boolean);
  const bad = sels.filter((x) => !/^(#fsEmgPaper|html\.fs-emg-(on|measure)|\.fsemg-|#rosterBox \.fsemg-)/.test(x) && !/^@/.test(x));
  t('部品の箱の id か、部品の接頭辞つきの名前だけで書く', bad.length === 0, bad);
  t('紙の箱は画面では出さない', /#fsEmgPaper\s*\{[^}]*display:\s*none/.test(css));
  t('印刷の時は紙の箱だけを出す', /@media print[\s\S]*html\.fs-emg-on body\s*>\s*\*:not\(#fsEmgPaper\)\s*\{\s*display:\s*none\s*!important/.test(css));
  t('現場の一覧のボタンは 44px 以上・文字 16px 以上', /\.fsemg-btn[^}]*min-height:\s*44px/.test(css) && /\.fsemg-btn[^}]*font-size:\s*1rem/.test(css));
}

say('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
