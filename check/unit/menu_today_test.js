/* menu_today_test.js — メニューの先頭の「今日やること」の帯（2026-12-09 本人指示）
   実行: node check/unit/menu_today_test.js
   守ること:
     1. 札の文（各画面が残した控えを dueText・dueLegal で読んだ答え）をそのまま写し、帯で新しく数えない（localStorage を読まない・書かない）
     2. 急ぐ順（赤の札 → 期限切れ・超過・過ぎた → 今日まで・7日以内 → 30日以内・要注意・次はあと → そのほか）に5つまで。同じ順はタイルの並び
     3. 押すと札と同じ行き先（dueGo があればそれ・無ければタイルの行き先）。行き先は同じサイトの画面の URL の形だけ
     4. よく使うの写しは二重に数えない・札が無ければ帯を隠す・印刷しない
     5. 組み立て・組み直し・札の付け直しのたびに帯も組み直す
   ★画面は架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const INDEX = fs.readFileSync(process.env.INDEX_HTML || path.join(ROOT, 'index.html'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); } }

const b = INDEX.indexOf('/* TODAY_BEGIN'), e = INDEX.indexOf('/* TODAY_END */');
if (b < 0 || e < 0) { console.log('TODAY の区間が見つからない'); process.exit(1); }
const box = {}; vm.createContext(box);
vm.runInContext(INDEX.slice(b, e) + '\nthis.todayPick = todayPick;', box);
const P = box.todayPick;

const it = (nm, txt, legal) => ({ nm, txt, legal: legal || '', go: 'x.html' });
let r = P([it('A', '未送信3（12/9時点）'), it('B', '30日以内2（12/9時点）'), it('C', '期限切れ1（12/9時点）'), it('D', '期限切れ2', '法定の期限切れ1'), it('E', '今日まで（12/9時点）')]);
t('急ぐ順に並ぶ（赤の札のあるタイルが先）', r.list.map((x) => x.nm).join('') === 'DCEBA', r.list.map((x) => x.nm));
r = P([it('A', '見直し待ち1'), it('B', '超過1'), it('C', '候補日を過ぎた2'), it('D', '要注意1'), it('E', '次はあと3日'), it('F', '期限切れ4'), it('G', '結果まだ1')]);
t('最大5つ・入らなかった数を返す', r.list.length === 5 && r.rest === 2, r);
t('同じ順はタイルの並び', r.list.map((x) => x.nm).join('') === 'BCFDE', r.list.map((x) => x.nm));
t('文はそのまま写す', P([it('A', '期限切れ1・30日以内2（12/9時点）')]).list[0].txt === '期限切れ1・30日以内2（12/9時点）');
r = P([it('A', '要注意1'), it('B', '定着面談 期限が近い1（12/12時点）'), it('C', '定着面談 期限を過ぎた1（12/12時点）')]);
t('定着面談: 期限を過ぎたは期限切れの段・期限が近いは30日以内の段', r.list.map((x) => x.nm).join('') === 'CAB', r.list.map((x) => x.nm));
r = P([it('A', '30日以内2（12/12時点）'), it('B', '要注意1'), it('C', '結果まだ1・7日以内の受診1（12/12時点）')]);
t('受診連絡の7日以内は今日までと同じ段（30日以内より先）', r.list.map((x) => x.nm).join('') === 'CAB', r.list.map((x) => x.nm));
t('札の無いタイルは出さない', P([it('A', ''), null]).list.length === 0);

/* 帯の組み立てを偽の画面で動かす */
const dtSrc = INDEX.slice(INDEX.indexOf('function drawToday()'), INDEX.indexOf('var cache = null, role = null'));
function node(tag, cls, text) {
  return { tag, className: cls || '', textContent: text == null ? '' : String(text), children: [], attrs: {}, hidden: true, parent: null,
    get firstChild() { return this.children[0] || null; },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    removeChild(c) { this.children.splice(this.children.indexOf(c), 1); },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    classList: { contains(c) { return false; } },
    querySelector(q) { return this.querySelectorAll(q)[0] || null; },
    querySelectorAll(q) { const out = []; const walk = (n) => n.children.forEach((c) => { if (match(c, q)) out.push(c); walk(c); }); walk(this); return out; },
    closest(q) { for (let n = this; n; n = n.parent) if (match(n, q)) return n; return null; } };
}
function match(n, q) {
  if (q === 'ul') return n.tag === 'ul';
  if (q === '.td-more') return n.className === 'td-more';
  if (q === '.due') return /(^| )due( |$)/.test(n.className);
  if (q === '.paperdue') return n.className === 'paperdue';
  if (q === '.certdue') return n.className === 'certdue';
  if (q === '.nm') return n.className === 'nm';
  if (q === '.sec-freq') return /sec-freq/.test(n.className);
  if (q === '[data-office-only]') return 'data-office-only' in n.attrs;
  if (q === 'a.tile[data-due]') return n.tag === 'a' && 'data-due' in n.attrs;
  return false;
}
function tile(sec, nm, key, href, dues, extra) {
  const a = node('a', 'tile'); a.setAttribute('data-due', key); a.setAttribute('href', href);
  Object.entries(extra || {}).forEach(([k, v]) => a.setAttribute(k, v));
  a.appendChild(node('span', 'nm', nm));
  dues.forEach(([txt, legal]) => { const d = node('span', legal ? 'due legal' : 'due', txt); d.classList = { contains: (c) => c === 'legal' && !!legal }; a.appendChild(d); });
  sec.appendChild(a); return a;
}
function runBand(field, build) {
  const main = node('main'); const band = node('nav'); band.appendChild(node('ul'));
  build(main);
  const box = { main, el: node, document: { getElementById: () => band, documentElement: { classList: { contains: (c) => c === 'is-field' && field } } } };
  vm.createContext(box); vm.runInContext(INDEX.slice(b, e) + dtSrc + '\nthis.drawToday = drawToday;', box);
  box.drawToday();
  return { band, links: band.querySelector('ul').children.map((li) => li.children[0]) };
}
let o = runBand(false, (m) => {
  const fq = node('section', 'sec sec-freq'); m.appendChild(fq);
  tile(fq, '設備', 'eql_menu_due', 'equip-log.html', [['期限切れ2', false], ['法定の期限切れ1', true]], { 'data-due-go': 'equip-log.html?view=due' });
  const s = node('section', 'sec'); m.appendChild(s);
  tile(s, '設備', 'eql_menu_due', 'equip-log.html', [['期限切れ2', false], ['法定の期限切れ1', true]], { 'data-due-go': 'equip-log.html?view=due' });
  tile(s, '計画書', 'tp_menu_due', 'training-plan.html', [['要注意1', false]]);
  tile(s, '悪い行き先', 'x_menu_due', 'javascript:alert(1)', [['期限切れ9', false]]);
  tile(s, '札なし', 'y_menu_due', 'y.html', []);
});
t('よく使うの写しは数えず、1タイル1行', o.links.length === 2, o.links.map((l) => l.attrs.href));
t('赤の札とふつうの札を同じ行に出す', o.links[0].children.map((c) => c.textContent).join('|') === '設備|法定の期限切れ1|期限切れ2', o.links[0].children.map((c) => c.textContent));
t('札の行き先（dueGo）を先に使う', o.links[0].attrs.href === 'equip-log.html?view=due');
t('dueGo が無ければタイルの行き先', o.links[1].attrs.href === 'training-plan.html');
t('形の合わない行き先は出さない', !o.links.some((l) => /javascript/.test(l.attrs.href)));
t('札があれば帯を出す', o.band.hidden === false);
o = runBand(true, (m) => { const s = node('section', 'sec'); s.setAttribute('data-office-only', ''); m.appendChild(s); tile(s, '設備', 'eql_menu_due', 'equip-log.html', [['期限切れ2', false]]); });
t('現場端末では事務所専用のタイルを数えず帯を隠す', o.links.length === 0 && o.band.hidden === true);
o = runBand(false, (m) => { const s = node('section', 'sec'); m.appendChild(s); for (let i = 0; i < 7; i++) tile(s, 'T' + i, 'k' + i + '_due', 't' + i + '.html', [['期限切れ' + (i + 1), false]]); });
t('6つ以上はほかの件数を1行で出す', o.links.length === 5 && /ほか2件/.test((o.band.querySelector('.td-more') || {}).textContent || ''));

/* 書類の台帳の札（2026-12-26）: 同じタイルのほかの札と別の1行・台帳の窓を指す */
o = runBand(false, (m) => { const s = node('section', 'sec'); m.appendChild(s); const a = tile(s, '入居者マスタ', 'rm_yjrev_due', 'resident-master.html', [['見直し待ち2', false]]); a.appendChild(node('span', 'paperdue', '今週動く書類3')); });
t('書類の台帳の札は別の1行にして、台帳の窓を指す', o.links.map((l) => l.attrs.href + '|' + l.children.map((c) => c.textContent).join('/')).join() === 'resident-master.html?open=paper|書類の台帳/今週動く書類3,resident-master.html|入居者マスタ/見直し待ち2', o.links.map((l) => l.attrs.href));
/* 帯の組み立て（drawToday） */
const dt = dtSrc;
t('帯は端末の控えを読まない・書かない', !/localStorage|dueText\(|dueLegal\(/.test(dt));
t('札（.due）の文だけを写す', /querySelectorAll\('\.due'\)/.test(dt) && /textContent/.test(dt));
t('よく使うの写しは数えない', /sec-freq/.test(dt));
t('行き先は dueGo を先に・同じサイトの形だけ', dt.includes("getAttribute('data-due-go') || a.getAttribute('href')") && dt.includes('/^[a-z0-9-]+\\.html('));
t('札が無ければ隠す', /band\.hidden = !pick\.list\.length/.test(dt));
t('textContent で入れる（innerHTML なし）', !/innerHTML/.test(dt));
t('帯は main の前・初めは隠す', /<nav id="todayBand"[^>]*hidden>[\s\S]*?<main id="menu">/.test(INDEX));
t('字は15px（画面の下限）', /\.today a \{[^}]*font-size: 0\.9375rem/.test(INDEX) && /\.today \.td-u \{[^}]*font-size: 0\.9375rem/.test(INDEX));
t('印刷しない', /@media print \{ \.today \{ display: none !important; \} \}/.test(INDEX));
t('組み立て・組み直し・付け直しで組み直す', (INDEX.match(/drawToday\(\);/g) || []).length >= 3);

console.log(`\nmenu_today_test: ${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
