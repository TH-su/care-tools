/* 使い方の頁の「画面ごとの使い方」（2026-11-13 代表者の指示・2026-12-06 本人指示で全画面・3つと3組・画面の絵の形にした）と、
 * ?sec=<画面> で節へ飛ぶ部品（help-sec.js）の試験。
 * 確かめること:
 *   A 公開している画面（.gitignore で公開を許した直下の .html）に、節が1つずつ残らずある（節の無い画面が残ったら落ちる）。
 *     各節は「できること」ちょうど3つ・「よくある困りごと」ちょうど3組（見出しと対処）と、画面の絵（help-img/<画面>.webp・
 *     公開の許可リストにある・ファイルがある・形が webp）を持つ。目次から全部の節へ飛べる。見出しは焦点を当てられる（tabindex="-1"）。
 *     「はじめて使う時」は先頭の「困っていることから探す」のすぐ下のまま
 *   B help-sec.js の対応表の値が、節の見出しの id と一致する（足し忘れ・余りが無い）。help.html は同じサイトの部品として読む。
 *     公開の許可リストに部品がある
 *   C 決まった値の時だけ、その見出しへスクロールして焦点を当てる。決まっていない値・壊れた値・タグ入りの値では何もしない
 *     （画面に書かない・innerHTML・console を使わない）
 *   D 節に電話番号らしい数字の並び・tel: のリンク・メールアドレスが無い
 * 架空データだけを使う。実行: node check/unit/help_sections_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const H = read('help.html');
const J = read('help-sec.js');
const GI = read('.gitignore');
let ok = 0, ng = 0;
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

/* 節を持たなくてよい画面（理由つき）。ここに足す時は理由も書く */
const NO_SECTION = {
  'help.html': '使い方の頁そのもの',
  'kotowaza-jiten.html': '移転済みの案内だけ（介護の業務画面ではない）'
};
/* 公開している直下の画面＝.gitignore の「!/名前.html」の行（手元にだけあるファイルに頼らない） */
const PUBLIC = [...GI.matchAll(/^!\/([a-z0-9-]+)\.html$/gm)].map((m) => m[1]);
const KEYS = PUBLIC.filter((k) => !Object.prototype.hasOwnProperty.call(NO_SECTION, k + '.html'));
const hidOf = (k) => (k === 'login' ? 'h-login-screen' : 'h-' + k);

console.log('\n— A. 画面ごとの節（全画面） —');
t('公開している画面の一覧が読める（20画面以上）', PUBLIC.length >= 20, PUBLIC.length);
for (const k of Object.keys(NO_SECTION)) t('節を持たなくてよい画面 ' + k + ' は公開の一覧にある（古い除外を残さない）', PUBLIC.indexOf(k.replace(/\.html$/, '')) >= 0);
const secIds = [...H.matchAll(/<section class="cd hs" id="sec-([a-z0-9-]+)"/g)].map((m) => m[1]);
t('節の無い画面が残っていない', KEYS.every((k) => secIds.indexOf(k) >= 0), KEYS.filter((k) => secIds.indexOf(k) < 0));
t('公開していない画面の節が無い（余りが無い）・同じ節が2つ無い', secIds.every((k) => KEYS.indexOf(k) >= 0) && new Set(secIds).size === secIds.length, secIds.filter((k) => KEYS.indexOf(k) < 0));
const names = {};
for (const k of KEYS) {
  const hid = hidOf(k);
  const at = H.indexOf('<section class="cd hs" id="sec-' + k + '" aria-labelledby="' + hid + '">');
  const end = H.indexOf('</section>', at);
  const sec = at >= 0 ? H.slice(at, end) : '';
  const hm = new RegExp('<h2 id="' + hid + '" tabindex="-1">([^<]+)</h2>').exec(sec);
  const name = hm ? hm[1] : k;
  names[k] = name;
  t(name + ': 節の見出しがあり、焦点を当てられる', at > 0 && !!hm);
  const can = (/<ul class="hs-can">([\s\S]*?)<\/ul>/.exec(sec) || [])[1] || '';
  t(name + ': 「できること」がちょうど3つ', /<p class="hs-h">できること<\/p>/.test(sec) && (can.match(/<li>/g) || []).length === 3, (can.match(/<li>/g) || []).length);
  const faq = (/<dl class="hs-faq">([\s\S]*?)<\/dl>/.exec(sec) || [])[1] || '';
  const dt = (faq.match(/<dt>/g) || []).length, dd = (faq.match(/<dd>/g) || []).length;
  t(name + ': 「よくある困りごと」がちょうど3組（見出しと対処）', /<p class="hs-h">よくある困りごと<\/p>/.test(sec) && dt === 3 && dd === 3, [dt, dd]);
  t(name + ': 何の画面かの1文がある', /<p class="hs-lead">[^<]{4,}/.test(sec));
  const img = 'help-img/' + k + '.webp';
  t(name + ': 画面の絵（' + img + '）を架空のデータと書いて添えている', sec.indexOf('<img src="' + img + '"') > 0 && /alt="[^"]+（架空のデータ）"/.test(sec) && /<figcaption>画面の例（架空のデータ）<\/figcaption>/.test(sec));
  let isWebp = false;
  try { const b = fs.readFileSync(path.join(ROOT, img)); isWebp = b.length > 1000 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP'; } catch (e) { isWebp = false; }
  t(name + ': 絵のファイルがあり webp の形', isWebp);
  t(name + ': 目次から節へ飛べる', H.indexOf('<a href="#' + hid + '">' + name + '</a>') > 0);
}
t('画面の絵は公開の許可リストにあり、webp のほかは公開しない（フォルダを開けた後に中を閉じ、webp だけ開ける）', /^!\/help-img\/\n\/help-img\/\*\n!\/help-img\/\*\.webp$/m.test(GI));
t('画面の絵を撮る道具は公開の許可リストにある', /^!\/check\/help-shots\.mjs$/m.test(GI) || /^!\/check\/\*\.mjs$/m.test(GI));
const s = H.indexOf('id="h-start"'), toc = H.indexOf('id="h-screens"'), tr = H.indexOf('id="h-trouble"');
const hf = H.indexOf('id="hf-box"');
t('「はじめて使う時」は探す入口（2026-12-06 本人指示で頁の先頭）のすぐ下のまま（目次はその下）', hf > 0 && s > hf && toc > s && tr > toc, [hf, s, toc, tr]);
t('「ログインが必要です」の帯の節（#h-login）はそのまま残っている', /<h2 id="h-login"[ >]/.test(H));
t('応募者向けの欄（#privacy）はそのまま残っている', /<section class="cd" id="privacy" aria-labelledby="h-privacy">/.test(H));

console.log('\n— B. 対応表と読み込み —');
const mapSrc = (/var SEC = (\{[\s\S]*?\});/.exec(J) || [])[1] || '{}';
const MAP = vm.runInNewContext('(' + mapSrc + ')', {});
const want = Object.fromEntries(KEYS.map((k) => [k, hidOf(k)]));
const sortObj = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
t('対応表は節のある画面の値だけで、節の見出しの id と一致する', sortObj(MAP) === sortObj(want), MAP);
t('help.html は同じサイトの部品として読む（?v= 付き）', /<script src="help-sec\.js\?v=[0-9.-]+"><\/script>/.test(H));
t('公開の許可リストに部品がある', /^!\/help-sec\.js$/m.test(GI));
t('部品は innerHTML・document.write・console を使わない', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|console\./.test(J));

console.log('\n— C. ?sec= の動き —');
function run(search, readyState) {
  const calls = [];
  const heads = {};
  for (const k of KEYS) {
    const hid = hidOf(k);
    heads[hid] = {
      id: hid,
      scrollIntoView(o) { calls.push(['scroll', hid, o]); },
      focus(o) { calls.push(['focus', hid, o]); },
      set textContent(v) { calls.push(['write', hid]); },
      set innerHTML(v) { calls.push(['write', hid]); }
    };
  }
  let ready = null;
  const doc = {
    readyState: readyState || 'complete',
    getElementById(id) { calls.push(['get', id]); return Object.prototype.hasOwnProperty.call(heads, id) ? heads[id] : null; },
    addEventListener(ev, fn) { if (ev === 'DOMContentLoaded') ready = fn; },
    createElement() { calls.push(['create']); return {}; },
    write() { calls.push(['write']); }
  };
  const box = { window: { location: { search } }, document: doc, String, Object };
  box.window.document = doc;
  vm.createContext(box);
  let err = null;
  try { vm.runInContext(J, box); if (ready) ready(); } catch (e) { err = e.message; }
  return { calls, err };
}
for (const k of KEYS) {
  const hid = hidOf(k);
  const r = run('?sec=' + k);
  const sc = r.calls.find((c) => c[0] === 'scroll'), fo = r.calls.find((c) => c[0] === 'focus');
  t('?sec=' + k + ' → ' + hid + ' へスクロールして焦点を当てる', !r.err && sc && sc[1] === hid && fo && fo[1] === hid && fo[2] && fo[2].preventScroll === true, r);
}
{
  const r = run('?x=1&sec=weight-record&y=2');
  t('ほかの値と並んでいても受ける', !r.err && r.calls.some((c) => c[0] === 'focus' && c[1] === 'h-weight-record'), r);
  const r2 = run('?sec=resident-master', 'loading');
  t('読み込み中なら、組み立て終わってから動く', !r2.err && r2.calls.some((c) => c[0] === 'focus' && c[1] === 'h-resident-master'), r2);
}
const BAD = ['', '?sec=', '?sec=unknown', '?sec=Care-Schedule', '?sec=care-schedulex', '?sec=care-schedule%3Cimg', '?sec=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E',
  '?sec=<img src=x onerror=alert(1)>', '?sec=h-care-schedule', '?sec=privacy', '?sec=help', '?sec=kotowaza-jiten', '?sec=__proto__', '?sec=constructor', '?sec=hasOwnProperty', '?section=care-schedule', '?xsec=care-schedule'];
for (const q of BAD) {
  const r = run(q);
  t('決まっていない値 ' + JSON.stringify(q) + ' では何もしない（見出しを探しもしない）', !r.err && r.calls.length === 0, r);
}
{
  /* 見出しが無い時（節を消した版など）も例外を出さない */
  const box = { window: { location: { search: '?sec=care-schedule' } }, document: { readyState: 'complete', getElementById() { return null; }, addEventListener() {} }, String, Object };
  vm.createContext(box);
  let err = null; try { vm.runInContext(J, box); } catch (e) { err = e.message; }
  t('見出しが見つからない時も止まらない', err === null, err);
}

console.log('\n— D. 連絡先を書かない —');
const a = H.indexOf('id="h-screens"'), b = H.indexOf('<!-- 応募者向けの個人情報の取り扱い');
const NEW = H.slice(a, b);
t('節に電話番号らしい数字の並び・tel:・メールアドレスが無い', a > 0 && b > a && !/\d{2,5}-\d{1,4}-\d{3,4}/.test(NEW) && !/tel:/i.test(NEW) && !/[\w.+-]+@[\w-]+\.[\w.]+/.test(NEW));

console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
process.exit(ng ? 1 : 0);
