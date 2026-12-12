/* フェイスシート（facesheet.html）の A4 の紙を、施設情報が読めなくても止めずに刷り、紙の右上に「施設情報が未設定」の印を付けることの試験
   （2026-12-06 本人指示）。
   守ること:
     A A4 の関門（fsFacGateA4_）: 読めても読めなくても刷る／待つ間の二重押しは無視する／待つ間に別の方・一覧へ移ったら刷らない
     B 誕生日一覧・食形態一覧の関門（fsFacGate_）は今までどおり読めなければ止める
     C 印（fs-fac-unset-on）: 詳細の画面で施設情報が読めない時だけ付ける／読めている・一覧の画面・確かめで例外の時の扱い／印刷の後に外し、印を付けた時だけ知らせる
     D 印の見た目: 紙の上の余白の右上の箱（@page の top-right）に出す＝本文を押し下げず重ならない・静的な CSS に書かない・文言は「施設情報が未設定」
     E 空だった catch の記録（fsCatchNote_）: 種類「空のcatch」・例外の名前だけ（文は渡さない）・場所の名前は su-silent の形・例外を外へ出さない
     F 印刷の道の空の catch が残っていない（食形態一覧・全体を印刷・薬効辞書の知らせ・印の付け外し）
   実行: node check/unit/facesheet_fac_unset_print_test.js（FACESHEET_HTML で別の facesheet.html を当てられる） */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const { readFacesheet } = require('../facesheet-page.cjs');
const HTML = process.env.FACESHEET_HTML || path.join(__dirname, '..', '..', 'facesheet.html');
const SRC = readFacesheet(HTML);
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
function lineOf(re) { const m = SRC.match(re); if (!m) throw new Error('見つかりません: ' + re); return m[0]; }
/* 「function 名前(」から中かっこの釣り合う所まで */
function grabFn(name) {
  const s = SRC.indexOf('function ' + name + '(');
  if (s < 0) throw new Error('関数が見つかりません: ' + name);
  let i = SRC.indexOf('{', s), d = 0;
  for (; i < SRC.length; i++) { const c = SRC[i]; if (c === '{') d++; else if (c === '}') { d--; if (d === 0) return SRC.slice(s, i + 1); } }
  throw new Error('閉じかっこが見つかりません: ' + name);
}
const settle = () => new Promise(r => setImmediate(r));
const MSG_VARS = lineOf(/var FS_FAC_NG_MS=\d+;/) + '\n' + lineOf(/var FS_FAC_NG_MSG='[^'\n]*';/) + '\n' +
  lineOf(/var FS_FAC_UNSET_MS=\d+;/) + '\n' + lineOf(/var FS_FAC_UNSET_MSG='[^'\n]*';/);

function classList() {
  const set = new Set();
  return { set, add: c => set.add(c), remove: c => set.delete(c), contains: c => set.has(c), toggle: (c, on) => { if (on) set.add(c); else set.delete(c); } };
}

(async () => {
  console.log('\n— A. A4 の関門（fsFacGateA4_）—');
  /* 関門は document（詳細の画面 sc-view）と curRec（開いている方）を見る */
  function mkGate(gate, opts) {
    opts = opts || {};
    const out = { toasts: [], went: 0 };
    const view = { classList: classList() }; if (opts.detail !== false) view.classList.add('on');
    const box = { Promise, toast: (m, ms) => out.toasts.push([m, ms]), suFacReady_: gate, curRec: opts.rec === undefined ? { id: 'F01' } : opts.rec,
      document: { getElementById: id => (id === 'sc-view' ? view : null) } };
    vm.createContext(box);
    vm.runInContext('var fsFacWaiting_=false;\n' + MSG_VARS + '\n' + grabFn('fsFacGate_') + '\n' + grabFn('fsFacGateA4_'), box);
    return { box, out, view };
  }
  {
    const g = mkGate(() => Promise.resolve(true));
    g.box.fsFacGateA4_(() => { g.out.went++; }); await settle();
    t('読めた時: 知らせずに刷る', g.out.went === 1 && g.out.toasts.length === 0, g.out);
  }
  {
    const g = mkGate(() => Promise.resolve(false));
    g.box.fsFacGateA4_(() => { g.out.went++; }); await settle();
    t('★読めない時: 止めずに刷る（刷る前には知らせない＝印刷の窓・デイ利用日の知らせに隠れるため、印刷の後に出す）', g.out.went === 1 && g.out.toasts.length === 0, g.out);
    const m = g.box.FS_FAC_UNSET_MSG;
    t('印刷の後の知らせ: 施設情報が読めなかった・「施設情報が未設定」の印を付けて印刷した', /施設情報が読めなかった/.test(m) && /「施設情報が未設定」/.test(m) && /印刷しました/.test(m), m);
    t('知らせは止めた時の案内（FS_FAC_NG_MSG）ではない', m !== g.box.FS_FAC_NG_MSG);
    t('知らせに技術の言葉を使わない', !/通信|GAS|JSON|facility-profile|設定ファイル/.test(m), m);
    t('知らせは1文', m.replace(/「[^」]*」/g, '').split('。').filter(x => x.trim()).length === 1, m);
  }
  {
    const rel = [];
    const g = mkGate(() => new Promise(r => rel.push(r)));
    g.box.fsFacGateA4_(() => { g.out.went++; }); g.box.fsFacGateA4_(() => { g.out.went++; }); g.box.fsFacGateA4_(() => { g.out.went++; });
    t('待つ間に3回押しても待ちは1本', rel.length === 1, rel.length);
    rel[0](false); await settle();
    t('待ちが終われば1回だけ刷り、止めを外す', g.out.went === 1 && g.box.fsFacWaiting_ === false, g.out);
  }
  {
    let rel = null;
    const g = mkGate(() => new Promise(r => { rel = r; }));
    g.box.fsFacGateA4_(() => { g.out.went++; }); g.box.curRec = { id: 'F02' }; rel(false); await settle();
    t('★待つ間に別の方を開いた → 刷らない（止めは外す）', g.out.went === 0 && g.box.fsFacWaiting_ === false, g.out);
    const g2 = mkGate(() => new Promise(r => { rel = r; }));
    g2.box.fsFacGateA4_(() => { g2.out.went++; }); g2.box.curRec = null; g2.view.classList.remove('on'); rel(false); await settle();
    t('★待つ間に一覧へ戻った → 刷らない（一覧の紙が施設情報なしで出ない）', g2.out.went === 0, g2.out);
    const g3 = mkGate(() => Promise.resolve(false), { rec: null });
    g3.box.fsFacGateA4_(() => { g3.out.went++; }); await settle();
    t('開いている方がいない時は刷らない', g3.out.went === 0, g3.out);
  }

  console.log('\n— B. 誕生日一覧・食形態一覧は今までどおり止める —');
  {
    const g = mkGate(() => Promise.resolve(false));
    g.box.fsFacGate_(() => { g.out.went++; }); await settle();
    t('fsFacGate_: 読めなければ刷らずに FS_FAC_NG_MSG を10秒出す', g.out.went === 0 && g.out.toasts.length === 1 && g.out.toasts[0][0] === g.box.FS_FAC_NG_MSG && g.out.toasts[0][1] === 10000, g.out);
    t('誕生日一覧のボタンは fsFacGate_ のまま', /\$\('bdayPrint'\)\.addEventListener\('click',function\(\)\{fsFacGate_\(bdayPrintGo_\)\}\);/.test(SRC));
    t('食形態一覧のボタンは fsFacGate_ のまま', /\$\('mealPrint'\)\.addEventListener\('click',function\(\)\{fsFacGate_\(fsPrintMeal\)\}\);/.test(SRC));
    t('印刷・全体を印刷のボタンは fsFacGateA4_ を通る',
      /\$\('printBtn'\)\.addEventListener\('click',function\(\)\{fsFacGateA4_\(/.test(SRC) && /\$\('printAllBtn'\)\.addEventListener\('click',function\(\)\{fsFacGateA4_\(/.test(SRC));
  }

  console.log('\n— C. 印の付け外し —');
  function mkMark(opts) {
    const body = { classList: classList() };
    const view = { classList: classList() };
    if (opts.detail) view.classList.add('on');
    const notes = [];
    const head = { kids: [], appendChild(el) { el.parentNode = head; head.kids.push(el); }, removeChild(el) { head.kids = head.kids.filter(k => k !== el); el.parentNode = null; } };
    const win = {
      SUFacility: opts.fac === undefined ? undefined : opts.fac,
      SUErrors: { note: (k, m, w) => notes.push([k, m, w]) },
      addEventListener() {}
    };
    const document = {
      body, head,
      createElement: () => ({ id: '', textContent: '', parentNode: null }),
      getElementById: id => (id === 'sc-view' ? (opts.noView ? null : view) : (head.kids.find(k => k.id === id) || null))
    };
    const toasts = [];
    const box = { window: win, SUFacility: win.SUFacility, document, toast: (m, ms) => toasts.push([m, ms]) };
    vm.createContext(box);
    vm.runInContext([MSG_VARS, lineOf(/var FS_FAC_UNSET_CSS='[^'\n]*';/), grabFn('fsCatchNote_'), grabFn('fsFacIsSet_'), grabFn('fsFacUnsetOn_'), grabFn('fsFacUnsetOff_')].join('\n'), box);
    const style = () => head.kids.filter(k => k.id === 'fsFacUnsetPage');
    return { box, body, notes, head, style, toasts };
  }
  const facOk = { ready: () => true }, facNg = { ready: () => false }, facThrow = { ready: () => { throw new TypeError('x'); } };
  let m;
  m = mkMark({ detail: true, fac: facNg }); m.box.fsFacUnsetOn_();
  t('★詳細の画面で施設情報が読めない → 印を付け、余白の印の CSS を1つだけ足す', m.body.classList.contains('fs-fac-unset-on') && m.style().length === 1 && m.style()[0].textContent === m.box.FS_FAC_UNSET_CSS);
  m.box.fsFacUnsetOn_();
  t('続けて呼んでも CSS は1つのまま', m.style().length === 1);
  m.box.fsFacUnsetOff_();
  t('印刷の後（afterprint）に印も CSS も外す', !m.body.classList.contains('fs-fac-unset-on') && m.style().length === 0);
  t('★印を付けて刷った後にだけ、印を付けて印刷したと8秒知らせる', m.toasts.length === 1 && m.toasts[0][0] === m.box.FS_FAC_UNSET_MSG && m.toasts[0][1] === 8000, m.toasts);
  m.box.fsFacUnsetOff_();
  t('外す道が2つ走っても知らせは1回（afterprint と印刷メディアの終了）', m.toasts.length === 1, m.toasts);
  m = mkMark({ detail: true, fac: facOk }); m.box.fsFacUnsetOn_(); m.box.fsFacUnsetOff_();
  t('施設情報が読めていた印刷の後には知らせない', m.toasts.length === 0, m.toasts);
  m = mkMark({ detail: true, fac: facOk }); m.body.classList.add('fs-fac-unset-on'); m.box.fsFacUnsetOn_();
  t('★施設情報が読めている（待つ間に届いた時も）→ 印を付けない（前の印も外す）', !m.body.classList.contains('fs-fac-unset-on') && m.style().length === 0);
  m = mkMark({ detail: true, fac: facNg }); m.box.fsFacUnsetOn_(); m.box.SUFacility = m.box.window.SUFacility = facOk; m.box.fsFacUnsetOn_();
  t('前に足した CSS も、施設情報が読めた次の印刷の前には外す', m.style().length === 0);
  m = mkMark({ detail: true, fac: undefined }); m.box.fsFacUnsetOn_();
  t('施設情報の部品が無い → 未設定として印を付ける', m.body.classList.contains('fs-fac-unset-on'));
  m = mkMark({ detail: true, fac: facThrow }); m.box.fsFacUnsetOn_();
  t('確かめで例外 → 未設定として印を付け、空のcatch として記録する（例外の名前だけ）',
    m.body.classList.contains('fs-fac-unset-on') && m.notes.length === 1 && m.notes[0][0] === '空のcatch' && m.notes[0][1] === 'TypeError' && m.notes[0][2] === 'facesheet:c.fsFacIsSet_.1', m.notes);
  m = mkMark({ detail: false, fac: facNg }); m.box.fsFacUnsetOn_();
  t('一覧の画面（誕生日一覧・食形態一覧を含む）の紙には付けない', !m.body.classList.contains('fs-fac-unset-on') && m.style().length === 0);
  m = mkMark({ noView: true, fac: facNg }); m.box.fsFacUnsetOn_();
  t('詳細の画面が見つからない時は付けない', !m.body.classList.contains('fs-fac-unset-on'));
  t('印刷の直前（beforeprint）に付け、afterprint で外す（ボタンも Cmd/Ctrl+P も通る）',
    /window\.addEventListener\('beforeprint',fsFacUnsetOn_\);/.test(SRC) && /window\.addEventListener\('afterprint',fsFacUnsetOff_\);/.test(SRC));
  t('afterprint が来ない環境でも、印刷メディアを抜けたら外す（true を一度見た後の false だけ）',
    /var _fsfuFn=function\(ev\)\{ if\(ev\.matches\)\{ fsFacUnsetMqSeen_=true; return; \} if\(!fsFacUnsetMqSeen_\) return; fsFacUnsetMqSeen_=false; fsFacUnsetOff_\(\); \};/.test(SRC));

  console.log('\n— D. 印の見た目 —');
  {
    const box = {}; vm.createContext(box); vm.runInContext(lineOf(/var FS_FAC_UNSET_CSS='[^'\n]*';/), box);
    const css = box.FS_FAC_UNSET_CSS;
    t('★紙の上の余白の右上の箱に出す（本文の中に置かない＝重ならず押し下げない・どのページにも出る）', /^@media print\{@page\{@top-right\{/.test(css), css);
    t('文言は「施設情報が未設定」', /content:"施設情報が未設定"/.test(css), css);
    t('小さな字（7pt）・黒', /font-size:7pt/.test(css) && /color:#000/.test(css), css);
    t('静的な CSS には書かない（施設情報がある時の紙は1pxも変えない）', !(SRC.match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).some(x => /@top-right/.test(x)) && SRC.split('@top-right').length === 2);
    t('画面に印の部品を置かない', !/施設情報が未設定<\/div>/.test(SRC));
  }

  console.log('\n— E. 空だった catch の記録（fsCatchNote_）—');
  {
    const got = [], hits = [];
    const box = { window: { SUErrors: { note: (k, m, w) => got.push([k, m, w]) }, SUSilent: { hit: w => hits.push(w) } } };
    vm.createContext(box); vm.runInContext(grabFn('fsCatchNote_'), box);
    box.fsCatchNote_('c.fsPrintAll.1', new RangeError('氏名などの文が入っていても渡さない'));
    t('★種類「空のcatch」・例外の名前だけ・facesheet:場所', JSON.stringify(got[0]) === JSON.stringify(['空のcatch', 'RangeError', 'facesheet:c.fsPrintAll.1']), got);
    t('回数は su-silent へ場所の名前だけ', hits[0] === 'facesheet:c.fsPrintAll.1', hits);
    box.fsCatchNote_('c.x.1', '文字の例外'); box.fsCatchNote_('c.x.1', { name: '日本語の名前' });
    t('名前の無い・形の違う例外は「例外」', got[1][1] === '例外' && got[2][1] === '例外', got);
    const re = /^([a-z]{2,12}):(c\.[A-Za-z0-9_$]{1,34}\.[0-9]{1,4})$/;   /* su-silent.js の WHERE_RE と同じ形 */
    const used = [...SRC.matchAll(/fsCatchNote_\('([^']+)'/g)].map(x => 'facesheet:' + x[1]);
    t('使っている場所の名前が全部 su-silent の形に合う', used.length >= 6 && used.every(w => re.test(w)), used);
    t('使っている場所の名前が重ならない', new Set(used).size === used.length, used);
    const b2 = { window: { SUErrors: { note: () => { throw new Error('壊れた'); } }, SUSilent: { hit: () => { throw new Error('壊れた'); } } } };
    vm.createContext(b2); vm.runInContext(grabFn('fsCatchNote_'), b2);
    let threw = null; try { b2.fsCatchNote_('c.x.1', new Error('y')); } catch (e) { threw = String(e); }
    t('記録が壊れていても例外を外へ出さない', threw === null, threw);
    const b3 = { window: {} }; vm.createContext(b3); vm.runInContext(grabFn('fsCatchNote_'), b3);
    threw = null; try { b3.fsCatchNote_('c.x.1', new Error('y')); } catch (e) { threw = String(e); }
    t('記録の部品が無い古い画面でも例外を出さない', threw === null, threw);
  }

  console.log('\n— F. 印刷の道の空の catch が残っていない —');
  const empty = /\}catch\(e\)\{\}/;
  t('食形態一覧のボタンの印刷', !empty.test(grabFn('fsPrintMeal')));
  t('全体を印刷', !empty.test(grabFn('fsPrintAll')));
  const G = "if\\(typeof fsCatchNote_==='function'\\) fsCatchNote_\\(";
  t('食形態一覧の印刷メディアの保険', new RegExp("\\}catch\\(e\\)\\{ " + G + "'c\\.fsMealMq\\.1', e\\); \\}\\n\\}\\)\\(\\);").test(SRC));
  t('薬効辞書の知らせの印刷メディアの保険', new RegExp("\\}catch\\(e\\)\\{ " + G + "'c\\.fsPrintWarnMq\\.1', e\\); \\}").test(SRC));
  t('印の付け外しにも空の catch が無い', !empty.test(grabFn('fsFacIsSet_') + grabFn('fsFacUnsetOn_') + grabFn('fsFacUnsetOff_')) && new RegExp("\\}catch\\(e\\)\\{ " + G + "'c\\.fsFacUnsetMq\\.1', e\\); \\}").test(SRC));
  t('★記録を呼ぶ所は全部 typeof で確かめる（関数を切り出す試験の中でも落ちない）',
    (SRC.match(/fsCatchNote_\('c\./g) || []).length === (SRC.match(/if\(typeof fsCatchNote_==='function'\) fsCatchNote_\('c\./g) || []).length);
  t('中が空・コメントだけの catch は、記録の口と一字一句そろえる区画の7か所だけ', (SRC.match(/catch *(\([a-z_]*\))? *\{ *(\/\*[^*]*\*\/)? *\}/g) || []).length === 7);

  console.log(`\n${pass} 合格 / ${fail} 不合格`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
