/* フェイスシート（facesheet.html）の「階別の一覧を施設情報の floors() から作る」「印刷を止めた時の職員向けの1文」
   「写真つき一覧は入居者マスタの画面を開く入口に一本化する」の試験（2026-12-05）。
   守りたいこと:
     A fsFloorNos_: 階の番号は施設情報の floors() だけから作る（下の階から・重なりは1つ・1〜9の整数だけ）。
       施設情報の部品が無い・例外・使える階が無い時は １階・２階（今までどおり）
     B 一覧の「階別」「階別4列」: 本物の renderRoster・secHtml・roomToFloor・floorLbl と本物の su-facility.js で描く。
       既定（2階建て）は今までと同じ区画、平屋は「２階入居者」を出さない、3階建ては3階の区画を出す、
       1階の無い施設は「１階入居者」を出さない。階の分からない方は必ず「階未設定」に出す。階別（左右）で片側0名でも空の箱を置く
     C 施設情報が後から届いた時: 階の並びが変わった時だけ一覧を描き直す（既定のままなら描き直さない・階別以外では描き直さない）
     D 印刷を止めた時の案内: 1文（「。」で区切った文が1つ）で、次にすること（読み込み直す）と頼む相手（施設の管理者）と
       伝える言葉を含む。10秒出す。入居者マスタ・デイ利用表と一字一句そろえる SU_FAC_NG_MSG は変えていない
     E 写真つき一覧の入口: resident-master.html?view=pho を新しいタブで開くリンク。既定は隠し、事務所の端末だけ出す。
       紙には出さない。フェイスシートの中に写真つき一覧の表示（data-v="pho"）を作っていない
     F 詳細画面の入口（2026-12-06）: 開いている方の番号だけを付けて ?view=pho&id=番号 で開く（氏名は付けない・形の違う番号は付けない）。
       既定は隠し、事務所の端末だけ出す。紙には出さない（.detail-actions ごと消える）。一覧の画面の入口は番号なしのまま
   架空データだけを使う。実行: node check/unit/facesheet_floor_print_test.js
   ★出力に console.log を使わない（個人情報を出力に流さないための決まり・facesheet の他の試験と同じ） */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { readFacesheet } = require('../facesheet-page.cjs');
const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = readFacesheet(process.env.FACESHEET_HTML || path.join(ROOT, 'facesheet.html'));
const FAC_SRC = read('su-facility.js');

let pass = 0, fail = 0;
const say = m => process.stdout.write(m + '\n');
function t(n, c, e) { if (c) { pass++; say('  ✓ ' + n); } else { fail++; say('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* 関数を名前で切り出す（facesheet_staff_words_test.js と同じ作法） */
function grabFn(src, name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('関数が見つかりません: ' + name);
  let depth = 0, seen = false, q = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i], p = src[i - 1];
    if (q) { if (c === q && p !== '\\') q = null; continue; }
    if (c === "'" || c === '"') { q = c; continue; }
    if (c === '{') { depth++; seen = true; }
    else if (c === '}') { depth--; if (seen && depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('関数の終わりが見つかりません: ' + name);
}
function lineOf(re) { const m = re.exec(SRC); if (!m) throw new Error('見つかりません: ' + re); return m[0]; }

/* 本物の su-facility.js に、端末の控えとして架空の施設情報を読ませる。profile が undefined なら施設情報なし */
function facility(floors) {
  const prof = floors === undefined ? undefined : { version: 1, facilityName: '見本ホーム', offices: [], floors };
  const box = { console, JSON, localStorage: { getItem: k => (k === 'su_facility_json_v1' && prof !== undefined ? JSON.stringify(prof) : null), setItem() {} } };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(FAC_SRC, box);
  return box.SUFacility;
}

/* 画面の本物の関数を入れる箱。偽物は小さな DOM と、カード（氏名だけの印）と体重の索引だけ */
const FNS = ['fsFloorNos_', 'roomToFloor', 'floorLbl', 'roomNo', 'byRoom', 'secHtml', 'renderRoster', 'fsFloorOnFacility_', 'rrSecHtml_', 'stdHtml_', 'rrTop_', 'rrKeys_'];
function makeBox(fac, opts) {
  opts = opts || {};
  const els = {
    q: { value: '' },
    rosterBox: { innerHTML: '', querySelectorAll: () => [] },
    rosterCount: { textContent: '' },
    'sc-list': { classList: { contains: c => c === 'on' && opts.listOn !== false } }
  };
  const box = {
    window: {}, JSON, String, Array, Object, Math, parseInt,
    $: id => els[id] || null,
    esc: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    rcardHtml: r => '<i data-id="' + r.masterId + '"></i>',
    rrowHtml: r => '<i class="rrow" data-id="' + r.masterId + '"></i>',
    byKana: (a, b) => String(a.kana || '').localeCompare(String(b.kana || ''), 'ja'),
    isField: () => false,
    buildWeightIndex: () => ({}),
    weightIdx: {},
    fsOn_: () => true,
    fsNoCfgMsg_: () => '',
    fsNoteAs_: () => {},
    roster: opts.roster || [],
    curFilter: 'active',
    curView: opts.view || 'fl2'
  };
  if (fac) { box.window.SUFacility = fac; box.SUFacility = fac; }
  vm.createContext(box);
  vm.runInContext('var fsFloorSig_=null;\n' + FNS.map(n => grabFn(SRC, n)).join('\n'), box);
  return { box, els };
}
/* 架空の入居者（居室の先頭が階）。99 は階未設定、空欄も階未設定 */
const ROSTER = [
  { masterId: 1, name: 'あ', kana: 'あ', room: '101' },
  { masterId: 2, name: 'い', kana: 'い', room: '１０２' },
  { masterId: 3, name: 'う', kana: 'う', room: '201' },
  { masterId: 4, name: 'え', kana: 'え', room: '305' },
  { masterId: 5, name: 'お', kana: 'お', room: '' },
  { masterId: 6, name: 'か', kana: 'か', room: '999' }
];
function titles(html) { return (html.match(/<h3>([^<]*)<span/g) || []).map(s => s.replace(/<h3>|<span/g, '')); }
function draw(floors, view, roster) {
  const fac = floors === null ? null : facility(floors);
  const { box, els } = makeBox(fac, { view, roster: roster || ROSTER });
  box.renderRoster();
  return { html: els.rosterBox.innerHTML, box, els };
}

say('\n— A. 階の番号（fsFloorNos_）—');
{
  const nos = fac => { const { box } = makeBox(fac); return Array.from(box.fsFloorNos_()); };
  t('施設情報の部品が無い → １階・２階（今までどおり）', JSON.stringify(nos(null)) === '[1,2]');
  t('施設情報に floors が無い（既定）→ １階・２階', JSON.stringify(nos(facility(undefined))) === '[1,2]');
  t('2階建て → [1,2]', JSON.stringify(nos(facility([{ no: 1, label: '１階' }, { no: 2, label: '２階' }]))) === '[1,2]');
  t('平屋 → [1]（2階を足さない）', JSON.stringify(nos(facility([{ no: 1, label: '１階' }]))) === '[1]');
  t('3階建て（並びが逆でも）→ [1,2,3]', JSON.stringify(nos(facility([{ no: 3, label: '３階' }, { no: 1, label: '１階' }, { no: 2, label: '２階' }]))) === '[1,2,3]');
  t('1階の無い施設 → [2,3]', JSON.stringify(nos(facility([{ no: 2, label: '２階' }, { no: 3, label: '３階' }]))) === '[2,3]');
  const odd = { floors: () => [{ no: 2 }, { no: 2 }, { no: 0 }, { no: 10 }, { no: '3' }, { no: 2.5 }, null, { no: 4 }] };
  t('重なり・0・10・文字・小数・空は捨てる → [2,4]', JSON.stringify(nos(odd)) === '[2,4]');
  t('floors() が例外 → １階・２階', JSON.stringify(nos({ floors: () => { throw new Error('x'); } })) === '[1,2]');
  t('floors() が配列でない・空 → １階・２階', JSON.stringify(nos({ floors: () => null })) === '[1,2]' && JSON.stringify(nos({ floors: () => [] })) === '[1,2]');
}

say('\n— B. 階別の一覧 —');
{
  let r = draw(undefined, 'fl2');
  t('既定（2階建て）: 区画は １階入居者・２階入居者・階未設定 の順', JSON.stringify(titles(r.html)) === JSON.stringify(['１階入居者', '２階入居者', '階未設定（居室が未登録・1/2以外で始まる）']), titles(r.html));
  t('既定: 305号室・999号室・居室なしの方は階未設定に入る（落とさない）', /階未設定[^]*data-id="4"[^]*$/.test(r.html) && /data-id="5"/.test(r.html) && /data-id="6"/.test(r.html));
  t('既定: 全角の居室番号（１０２）も１階に入る', r.html.indexOf('data-id="2"') < r.html.indexOf('２階入居者'));
  t('既定: 階別（左右）は2列の箱の中に階の区画を置く', /^<div class="fl-2col"><div class="rsec">/.test(r.html));
  r = draw(null, 'fl2');
  t('施設情報の部品が無くても既定と同じ区画', JSON.stringify(titles(r.html)) === JSON.stringify(['１階入居者', '２階入居者', '階未設定（居室が未登録・1/2以外で始まる）']), titles(r.html));
  r = draw([{ no: 1, label: '１階' }], 'fl2');
  t('平屋: 「２階入居者」を出さず、201号室の方は階未設定に入る', JSON.stringify(titles(r.html)) === JSON.stringify(['１階入居者', '階未設定（居室が未登録・1以外で始まる）']) && /階未設定[^]*data-id="3"/.test(r.html), titles(r.html));
  r = draw([{ no: 1, label: '１階' }, { no: 2, label: '２階' }, { no: 3, label: '３階' }], 'fl4');
  t('3階建て（階別4列）: ３階入居者の区画を出し、305号室の方はそこに入る', JSON.stringify(titles(r.html)) === JSON.stringify(['１階入居者', '２階入居者', '３階入居者', '階未設定（居室が未登録・1/2/3以外で始まる）']) && /３階入居者[^]*data-id="4"[^]*階未設定/.test(r.html), titles(r.html));
  t('3階建て（階別4列）: 4列の箱の中に並べる', /^<div class="fl-4col">/.test(r.html));
  r = draw([{ no: 2, label: '２階' }, { no: 3, label: '３階' }], 'fl2');
  t('1階の無い施設: 「１階入居者」を出さず、101号室の方は階未設定に入る', titles(r.html)[0] === '２階入居者' && titles(r.html).indexOf('１階入居者') < 0 && /階未設定[^]*data-id="1"/.test(r.html), titles(r.html));
  r = draw([{ no: 1, label: '本館1F' }, { no: 2, label: '本館2F' }], 'fl2');
  t('階の見出しは施設情報の label を使う', titles(r.html)[0] === '本館1F入居者' && titles(r.html)[1] === '本館2F入居者', titles(r.html));
  r = draw(undefined, 'fl2', [{ masterId: 7, name: 'き', kana: 'き', room: '201' }]);
  t('階別（左右）で1階が0名でも空の箱を置く（左=1階が崩れない）', /^<div class="fl-2col"><div><\/div><div class="rsec">/.test(r.html), r.html.slice(0, 60));
}

say('\n— B2. 「標準」の階ごとの表（2026-12-26）—');
{
  const heads = html => (html.match(/aria-label="([^"]*)"/g) || []).map(s => s.slice(12, -1));
  let r = draw(undefined, 'std');
  t('既定: １階・２階・階未設定 の順で、全員をちょうど1回ずつ出す', JSON.stringify(heads(r.html)) === JSON.stringify(['１階 2名', '２階 1名', '階未設定（居室が未登録・1/2以外で始まる） 3名']) && (r.html.match(/data-id=/g) || []).length === 6, heads(r.html));
  r = draw([{ no: 1, label: '１階' }], 'std');
  t('平屋: ２階の表を出さない', heads(r.html).length === 2 && heads(r.html)[0] === '１階 2名', heads(r.html));
  r = draw(undefined, 'std', [ROSTER[2]]);
  t('片方の階が0名でも表の場所は動かさず、いない事を書く', heads(r.html)[0] === '１階 0名' && /該当する方はいません/.test(r.html) && !/階未設定/.test(r.html), heads(r.html));
}

say('\n— C. 施設情報が後から届いた時の描き直し —');
{
  /* 部品が無い状態で描いた後に、3階建ての施設情報が届いた */
  /* 偽の施設情報。floorOf・floorLabel は本物と同じく floors() から引く（届いた後の floors に追従する） */
  const late = { floors: () => [{ no: 1, label: '１階' }, { no: 2, label: '２階' }] };
  late.floorOf = room => { const m = /^([1-9])/.exec(String(room || '')); const n = m ? +m[1] : 0; return late.floors().some(x => x.no === n) ? n : 0; };
  late.floorLabel = no => (late.floors().find(x => x.no === no) || { label: no + '階' }).label;
  const { box, els } = makeBox(late, { view: 'fl2', roster: ROSTER });
  box.renderRoster();
  const first = els.rosterBox.innerHTML;
  box.fsFloorOnFacility_();
  t('階の並びが同じ（既定のまま）なら描き直さない', els.rosterBox.innerHTML === first);
  late.floors = () => [{ no: 1, label: '１階' }, { no: 2, label: '２階' }, { no: 3, label: '３階' }];
  box.fsFloorOnFacility_();
  t('階の並びが変わったら描き直す（３階入居者が出る）', titles(els.rosterBox.innerHTML).indexOf('３階入居者') >= 0, titles(els.rosterBox.innerHTML));
  const b2 = makeBox(late, { view: 'kana', roster: ROSTER });
  b2.box.fsFloorSig_ = '1/2'; b2.els.rosterBox.innerHTML = 'そのまま';
  b2.box.fsFloorOnFacility_();
  t('階で分けない表示（五十音など）を見ている時は描き直さない', b2.els.rosterBox.innerHTML === 'そのまま');
  /* 「標準」も階ごとの表になった（2026-12-26）ので、階別と同じように描き直す */
  const b5 = makeBox(late, { view: 'std', roster: ROSTER });
  b5.box.fsFloorSig_ = '1/2'; b5.els.rosterBox.innerHTML = 'そのまま';
  b5.box.fsFloorOnFacility_();
  t('「標準」を見ている時も、階の並びが変わったら描き直す', /aria-label="３階 1名"/.test(b5.els.rosterBox.innerHTML), b5.els.rosterBox.innerHTML.slice(0, 200));
  const b3 = makeBox(late, { view: 'fl2', roster: ROSTER, listOn: false });
  b3.box.fsFloorSig_ = '1/2'; b3.els.rosterBox.innerHTML = 'そのまま';
  b3.box.fsFloorOnFacility_();
  t('一覧の画面を見ていない（詳細を開いている）時は描き直さない', b3.els.rosterBox.innerHTML === 'そのまま');
  const b4 = makeBox(late, { view: 'fl2', roster: ROSTER });
  b4.els.rosterBox.innerHTML = 'そのまま';
  b4.box.fsFloorOnFacility_();
  t('まだ一度も階別を描いていない時は描き直さない', b4.els.rosterBox.innerHTML === 'そのまま');
  t('施設情報が届いた合図（onReady）に描き直しをつないでいる', /SUFacility\.onReady\(fsFloorOnFacility_\)/.test(SRC));
}

say('\n— D. 印刷を止めた時の案内 —');
{
  const box = {};
  vm.createContext(box);
  vm.runInContext(lineOf(/var FS_FAC_NG_MS=\d+;/) + '\n' + lineOf(/var FS_FAC_NG_MSG='[^'\n]*';/), box);
  const m = box.FS_FAC_NG_MSG;
  const sentences = m.replace(/「[^」]*」/g, '').split('。').filter(s => s.trim());
  t('1文で書く（かぎかっこの外に「。」の区切りが無い）', sentences.length === 1, m);
  t('何が起きたか（施設情報が読めず印刷を止めた）', /施設情報が読め/.test(m) && /印刷を止め/.test(m));
  t('次にすること（画面を読み込み直す）', /読み込み直/.test(m));
  t('頼む相手（施設の管理者）と伝える言葉（「…」）', /施設の管理者に「[^」]+」と伝えて/.test(m));
  t('技術の言葉を使わない（通信・GAS・JSON・設定ファイル）', !/通信|GAS|JSON|facility-profile|設定ファイル/.test(m), m);
  t('10秒出す（2.6秒では読み切れない）', box.FS_FAC_NG_MS === 10000);
  /* 関門が実際にこの案内を長く出す */
  const out = [];
  const g = { Promise, toast: (a, ms) => out.push([a, ms]), suFacReady_: () => Promise.resolve(false) };
  vm.createContext(g);
  vm.runInContext('var fsFacWaiting_=false;\n' + lineOf(/var FS_FAC_NG_MS=\d+;/) + '\n' + lineOf(/var FS_FAC_NG_MSG='[^'\n]*';/) + '\n' + grabFn(SRC, 'fsFacGate_'), g);
  let went = 0;
  g.fsFacGate_(() => { went++; });
  Promise.resolve().then(() => new Promise(r => setImmediate(r))).then(() => {
    t('施設情報が読めない時: 刷らずに、この案内を10秒出す', went === 0 && out.length === 1 && out[0][0] === m && out[0][1] === 10000, out);
    /* toast の既定の長さは今までどおり */
    const tb = { setTimeout: (fn, ms) => { tb.last = ms; return 1; }, clearTimeout() {}, $: () => ({ classList: { add() {}, remove() {} } }) };
    vm.createContext(tb);
    vm.runInContext(grabFn(SRC, 'toast'), tb);
    tb.toast('x'); const d1 = tb.last; tb.toast('x', 10000); const d2 = tb.last; tb.toast('x', 'a'); const d3 = tb.last;
    t('toast: 長さを渡さない時は今までどおり2.6秒・渡した時だけその長さ・おかしな値は2.6秒', d1 === 2600 && d2 === 10000 && d3 === 2600, [d1, d2, d3]);
    t('入居者マスタ・デイ利用表とそろえる SU_FAC_NG_MSG は変えていない', /var SU_FAC_NG_MSG = '⚠️ 施設情報が読めません。施設名や階を正しく刷れないため、印刷を中止しました。/.test(SRC));
  }).then(sectionE).then(done);
}

function sectionE() {
  say('\n— E. 写真つき一覧の入口 —');
  const row = (/<div class="pho-link-row" id="phoLinkRow" hidden>[^]*?<\/div>/.exec(SRC) || [''])[0];
  t('入口の行がある・既定は隠し（現場の端末で一瞬も出さない）', !!row);
  t('入居者マスタの写真つき一覧（?view=pho）を新しいタブで開くリンク', /<a class="pho-link" id="phoLink" href="resident-master\.html\?view=pho" target="_blank" rel="noopener">/.test(row));
  t('リンクに番号・氏名を載せない', !/[?&](id|masterId|name)=/.test(row));
  t('事務所の端末だけ出す（applyRoleBadge が現場では隠す）', /var pl=\$\('phoLinkRow'\); if\(pl\) pl\.hidden=f;/.test(SRC));
  t('紙には出さない（印刷の CSS で消す）', /\.modal,\.pho-link-row\{display:none !important\}/.test(SRC));
  t('フェイスシートの中に写真つき一覧の表示を作っていない（二重の一覧にしない）', !/data-v="pho"/.test(SRC) && !/RMPhoto|resident-photo\.js/.test(SRC));
  t('タブの並び（tablist）の外に置く（リンクをタブに混ぜない）', SRC.indexOf('id="phoLinkRow"') > SRC.indexOf('data-v="meal"'));
  const tap = /\.pho-link\{[^}]*min-height:44px/.test(SRC);
  t('押せる高さは 44px 以上', tap);
  sectionF();
}
function sectionF() {
  say('\n— F. 詳細画面の入口（その方のカードへ） —');
  const a = (/<a class="pho-link" id="phoLinkView"[^>]*>/.exec(SRC) || [''])[0];
  t('詳細画面に入口がある・既定は隠し・新しいタブ', /href="resident-master\.html\?view=pho"/.test(a) && /\shidden>$/.test(a) && /target="_blank" rel="noopener"/.test(a), a);
  const view = (/<section class="scr" id="sc-view">[^]*?<\/section>/.exec(SRC) || [''])[0];
  const acts = (/<div class="detail-actions">[^]*?<\/div>/.exec(view) || [''])[0];
  t('詳細画面の操作の段（.detail-actions）の中に置く', acts.indexOf('id="phoLinkView"') > 0);
  t('紙には出さない（.detail-actions は印刷で消える）', /\.hdr,\.bnav,\.detail-actions,[^{]*\{display:none !important\}/.test(SRC));
  t('hidden が inline-flex に負けない', /\.pho-link\[hidden\]\{display:none !important\}/.test(SRC));
  t('事務所の端末だけ出す（applyRoleBadge が現場では隠す）', /var pv=\$\('phoLinkView'\); if\(pv\) pv\.hidden=f;/.test(SRC));
  t('方を開くたびに行き先をその方の番号にする（openResident）', /function openResident\(id\)\{[^]*?fsPhoLinkFor_\(id\);/.test(SRC));
  /* 本物の fsPhoLinkFor_ を偽物の $ で動かす（架空の番号だけ） */
  const el = { h: '', setAttribute(k, v) { if (k === 'href') this.h = v; } };
  const ctx = { $: (id) => (id === 'phoLinkView' ? el : null), encodeURIComponent };
  vm.createContext(ctx);
  vm.runInContext(grabFn(SRC, 'fsPhoLinkFor_'), ctx);
  const go = (id) => { el.h = ''; ctx.fsPhoLinkFor_(id); return el.h; };
  t('数字の番号はそのまま付ける', go(12) === 'resident-master.html?view=pho&id=12', go(12));
  t('英数字の番号（架空 R01）も付ける', go('R01') === 'resident-master.html?view=pho&id=R01');
  t('形の違う番号（空白・記号・日本語・長すぎ）は付けない＝一覧の先頭で開く', ['', null, 'a b', '1&view=std', '架空', 'x'.repeat(33)].every((v) => go(v) === 'resident-master.html?view=pho'));
  t('氏名・ほかの項目を載せない', !/name=|masterId=/.test(grabFn(SRC, 'fsPhoLinkFor_')));
  t('一覧の画面の入口は番号なしのまま', /<a class="pho-link" id="phoLink" href="resident-master\.html\?view=pho" target/.test(SRC));
}
function done() {
  say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
}
