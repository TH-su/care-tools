/* 使い方の「見つからなかった言葉」の語の一覧（help-vocab.js）と節の言い換え（help-alias.js）の試験（2026-12-08 本人の決定 1）。
 * 架空データだけを使う。実行: node check/unit/help_alias_test.js
 * 確かめること:
 *   A 語の一覧: 形・印の重なり無し・印が語だけから決まる・氏名や病名に当たりうる語（denyWord）とひらがなで始まる語が無い・
 *     一覧は公開している画面だけから決まる（作り直すと同じになる・実名の一覧や氏名の指紋で外さない＝外した語が差で分からない）
 *   B 見つからなかった言葉の数え方: 一覧の語を含む時だけ語の印（v-…）。一覧に無い言葉・止める語は数えない。打った文字は印にも控えにも入らない
 *   C 語の控え（su_help_w）の読み直し・足し方・送る行・引き方
 *   D 言い換え: help-alias.js の全部の語が、本物の help.html で「見つかった」に入る（言い換えを外すと見つからない語は、足した後に見つかる）。
 *     語は一覧にあり・止める語でなく・節は help-sec.js と help.html にある。言い換えだけで当たった時の数える印は alias
 *   E 仕組み: 今「見つからなかった」に入る一覧の語を、言い換えに足すと次から「見つかった」に入る（help-alias.js が空でも確かめる）。
 *     足してもその語を含むほかの一覧の語が別の節に当たらない。選ぶ道具（help-alias-pick.mjs）は節が2つ以上の語・ほかの語を巻き込む語・外す語（印でも）を選ばない
 *   F メニューの送る部品が語の控えを help_miss_note へ送る・関数が無い時は控えたまま
 *   G 読み込み: help.html は一覧と言い換えを help-find.js より前に、写しの見比べは一覧を help-stats.js より前に読む。公開の許可リスト */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const C = require(path.join(ROOT, 'help-find-calc.js'));
const V = require(path.join(ROOT, 'help-vocab.js'));
const VOCAB_SRC = read('help-vocab.js');
const ALIAS = require(path.join(ROOT, 'help-alias.js'));
const H = read('help.html');
let ok = 0, ng = 0;
const NG = [];   // 落ちた確かめを最後にもう一度出す（試験をまとめて回す道具は終わりの40行だけを出すため）
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; const l = '  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : ''); NG.push(l); console.log(l); } }

/* help.html から help-find.js と同じ範囲で索引を作る（help_find_test.js と同じ読み方） */
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function buildIndex(html) {
  const out = [];
  const re = /<section class="cd(?: hs)?" id="sec-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/section>/g;
  let m;
  while ((m = re.exec(html))) {
    const key = m[1], body = m[2];
    const screen = strip((/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(body) || [])[1] || '');
    const dls = [...body.matchAll(/<dl class="hs-faq">([\s\S]*?)<\/dl>/g)].map((x) => x[1])
      .concat([...body.matchAll(/<details[\s\S]*?<\/details>/g)].flatMap((d) => [...d[0].matchAll(/<dl class="sup">([\s\S]*?)<\/dl>/g)].map((x) => x[1])));
    for (const dl of dls) {
      for (const p of dl.matchAll(/<dt(?: id="[a-z0-9-]+")?>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) out.push({ sec: key, screen, title: strip(p[1]), text: strip(p[2]) });
    }
  }
  return out;
}
const IDX = C.prep(buildIndex(H));
const SECS = new Set(IDX.map((e) => e.sec));
const SEC_KEYS = new Set([...read('help-sec.js').matchAll(/^\s*'([a-z0-9-]+)':\s*'h-/gm)].map((m) => m[1]));
const VID = /^v-[0-9a-z]{1,7}$/;

console.log('\n— A. 語の一覧 —');
t('一覧は [語, 節の並び] の組で、100語以上ある', Array.isArray(V) && V.length >= 100 && V.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string'), V.length);
t('語は正規化した形で、重ならない', V.every((p) => C.norm(p[0]) === p[0]) && new Set(V.map((p) => p[0])).size === V.length);
{
  const ids = V.map((p) => C.vocabId(p[0]));
  t('語の印は全部 v- の形で、重ならない', ids.every((x) => VID.test(x)) && new Set(ids).size === ids.length);
}
t('語の印は語だけから決まる（並びや一覧の作り直しで変わらない）', C.vocabId('ケアマネ一覧') === C.vocabId('ケアマネ一覧') && C.vocabId(' ケアマネ一覧 ') === C.vocabId('ケアマネ一覧') && C.vocabId('ケアマネ一覧') !== C.vocabId('居室一覧'));
{
  const bad = V.filter((p) => C.denyWord(p[0]) || /^[ぁ-ゟー]/.test(p[0]) || /^[\u3400-\u9fff]{7,}$/.test(p[0]));
  t('一覧に氏名・病名に当たりうる語・ひらがなで始まる語（「を出す」のような助詞で始まる断片）・漢字だけで7字以上の語が無い', bad.length === 0, bad.slice(0, 5));
}
t('止める語の型: 敬称・病名の終わり・剤形・長すぎる語', ['見本甲様', '見本乙さん', '糖尿病', '肺炎', '高血圧', '認知症', 'アムロジピン錠', '5mg', 'あいうえおかきくけこさしす'].every((w) => C.denyWord(w))
  && !C.denyWord('ケアマネ一覧') && !C.denyWord('居室一覧') && !C.denyWord('pdf'));
t('節の並びは、使い方に節のある画面の印だけ', V.every((p) => !p[1] || p[1].split(' ').every((s) => SEC_KEYS.has(s))));
{
  const B = read('check/build-help-vocab.mjs'), code = B.replace(/^ \*.*$/gm, '');
  t('作る道具は使い方の頁（架空の見本）・選択肢・スクリプトの文・入力の見本を読まない',
    B.includes("f !== 'help.html'") && code.includes('<select') && code.includes('<script') && !/placeholder/i.test(code));
  t('作る道具は実名の一覧・氏名の指紋で語を外さない（外すと公開の画面から作り直した一覧との差で、当たった語が分かるため）',
    !/resident_fp|names\.local|SU_NAME_GUARD_FILE|spawnSync/.test(code));
  /* 秘密の名簿（実名の一覧・入居者の氏名の指紋）があっても無くても、作る中身は同じ（公開の画面だけで決まる）。
     ★今の help-vocab.js と今の画面の一致は見ない（ほかの PR が画面の文を変えるたびに落ちるため。一覧は毎週の定期タスクが作り直す） */
  const cp = require('child_process'), os = require('os');
  const tmpN = fs.mkdtempSync(path.join(os.tmpdir(), 'help-vocab-names-'));
  let a = '', b = '';
  try {
    const nf = path.join(tmpN, 'names.txt');
    fs.writeFileSync(nf, V.slice(0, 20).map((p) => p[0]).join('\n') + '\n');   /* 一覧の語を「名簿」に書いても外されない */
    const envOf = (extra) => Object.assign({}, process['env'], extra);
    const run = (extra) => cp.execFileSync('node', [path.join(ROOT, 'check', 'build-help-vocab.mjs'), '--stdout'], { cwd: ROOT, encoding: 'utf8', env: envOf(extra) });
    a = run({ RESIDENT_FP_LIB: '/nonexistent', SU_NAME_GUARD_FILE: '/nonexistent' });
    b = run({ SU_NAME_GUARD_FILE: nf });
  } finally { fs.rmSync(tmpN, { recursive: true, force: true }); }
  t('一覧は公開している画面だけから決まる（実名の一覧・氏名の指紋の有無で中身が変わらない）', a.length > 1000 && a === b, [a.length, b.length]);
  t('作った中身を出すだけの時は、今の help-vocab.js を書き換えない', fs.readFileSync(path.join(ROOT, 'help-vocab.js'), 'utf8') === VOCAB_SRC);
}

console.log('\n— B. 見つからなかった言葉の数え方 —');
{
  const vocab = [['ケアマネ一覧', 'resident-master'], ['一覧', ''], ['糖尿病', '']];
  t('一覧の語を含む言葉は、いちばん長い語の印になる', C.missWord('ケアマネ一覧が見たい', vocab) === C.vocabId('ケアマネ一覧'));
  t('一覧に無い言葉は数えない（空）', C.missWord('ぽぽぽぽ', vocab) === '' && C.missWord('ほげほげ一', vocab) === '');
  t('止める語は一覧にあっても数えない', C.missWord('糖尿病の画面', [['糖尿病', '']]) === '');
  t('1文字の言葉は数えない', C.missWord('覧', vocab) === '');
  t('印に打った文字は入らない', !/ケア|一覧|見たい/.test(C.missWord('ケアマネ一覧が見たい', vocab)));
  t('一覧が読めない時は数えない', C.missWord('ケアマネ一覧', undefined) === '' && C.missWord('ケアマネ一覧', 'x') === '');
}

console.log('\n— C. 語の控え（su_help_w）—');
{
  const now = Date.parse('2026-12-08T03:00:00Z'), day = C.jstDay(now), vid = C.vocabId('ケアマネ一覧');
  let q = C.bumpW({}, vid, now);
  q = C.bumpW(q, vid, now);
  t('足すと「日|印」の組に回数', q[day + '|' + vid] === 2 && Object.keys(q).length === 1, q);
  t('印の形でない値は足さない（打った文字は入らない）', Object.keys(C.bumpW({}, 'ケアマネ', now)).length === 0 && Object.keys(C.bumpW({}, 'v-ケア', now)).length === 0);
  const dirty = {}; dirty[day + '|' + vid] = 3; dirty[day + '|ケアマネ'] = 1; dirty['2026-01-01|' + vid] = 1; dirty[day + '|v-1'] = 1.5; dirty['x'] = 1;
  t('読み直しは形の合う組だけ（古い日・小数・文字の組を捨てる）', JSON.stringify(C.cleanW(dirty, now)) === JSON.stringify({ [day + '|' + vid]: 3 }), C.cleanW(dirty, now));
  const items = C.itemsW(q);
  t('送る行は日・印・回数だけ', items.length === 1 && Object.keys(items[0]).sort().join() === 'd,n,v' && items[0].v === vid && items[0].n === 2);
  const q2 = C.bumpW(q, vid, now);
  t('送れた分だけ引く（送っている間に増えた分は残る）', C.subtractW(q2, items)[day + '|' + vid] === 1 && Object.keys(C.subtractW(q, items)).length === 0);
}

console.log('\n— D. 言い換え（help-alias.js）—');
t('言い換えは [語, 節] の組の並び', Array.isArray(ALIAS) && ALIAS.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string'));
{
  for (const [w, sec] of ALIAS) {
    const n = C.norm(w);
    /* 足す時は語の一覧の語だけ（help-alias-pick.mjs）。画面の文が変わって一覧から消えた後も、職員が前の言葉で打つので言い換えは残してよい */
    t('言い換え「' + w + '」→ ' + sec + ': 止める語でなく、正規化した形で書いてある', !C.denyWord(n) && n === w);
    t('言い換え「' + w + '」→ ' + sec + ': 節が help-sec.js と help.html の困りごとにある', SEC_KEYS.has(sec) && SECS.has(sec));
    const r = C.search(IDX, w, '', ALIAS), k = C.countKey(w, r);
    t('言い換え「' + w + '」: 本物の help.html で「見つかった」に入り、その節の困りごとが出る',
      k && k.k === 'hit' && r.list.some((x) => x.sec === sec), { k, top: r.list.slice(0, 3) });
    const r0 = C.search(IDX, w, '', []);
    if (!r0.list.length) t('言い換え「' + w + '」: 言い換えを外すと見つからない語で、足した後は印 alias で数える', k && k.t === 'alias', k);
  }
  t('言い換えの語は重ならない', new Set(ALIAS.map((p) => C.norm(p[0]) + '|' + p[1])).size === ALIAS.length);
}

console.log('\n— E. 足すと次から「見つかった」に入る仕組み —');
{
  /* 今「見つからなかった」に入る一覧の語（節つき）を、ためしに言い換えに足す */
  /* 選ぶ道具と同じ決まり: 節のある画面が1つだけ・この語を含むほかの語がみな同じ節の画面の語 */
  const secsOf = (p) => (p[1] || '').split(' ').filter(Boolean);
  const pickable = (p) => { const ss = secsOf(p).filter((x) => SECS.has(x)); return ss.length === 1 && !V.some((q) => q[0] !== p[0] && q[0].includes(p[0]) && !secsOf(q).includes(ss[0])); };
  const misses = V.filter((p) => pickable(p) && !C.search(IDX, p[0], '', ALIAS).list.length).slice(0, 10);
  t('今「見つからなかった」に入る一覧の語がある（ためす材料）', misses.length >= 3, misses.length);
  const extra = ALIAS.concat(misses.map((p) => [p[0], p[1].split(' ')[0]]));
  for (const [w, s] of misses) {
    const before = C.countKey(w, C.search(IDX, w, '', ALIAS));
    const r = C.search(IDX, w, '', extra), after = C.countKey(w, r);
    t('「' + w + '」は足す前は見つからない（語の印で数える）→ 足した後は見つかる（印 alias）',
      before && before.k === 'miss' && C.missWord(w, V) === C.vocabId(w) && after && after.k === 'hit' && after.t === 'alias' && r.list.every((x) => x.sec === s.split(' ')[0]),
      { before, after, n: r.list.length });
  }
  const one = misses[0];
  if (one) {
    const r = C.search(IDX, one[0] + 'が見つからない', '', extra);
    t('言い換えの語を含む長い言葉でも当たる（「' + one[0] + 'が見つからない」）', r.list.some((x) => x.sec === one[1].split(' ')[0]));
  }
  t('言い換えの印 alias は共通 DB の印の形', /^[a-z][a-z0-9-]{0,23}$/.test('alias'));
  t('ほかの言葉の当たりは言い換えで変わらない（「保存できない」は save のまま）', C.countKey('保存できない', C.search(IDX, '保存できない', '', extra)).t === 'save');
  {
    /* 足した語を含むほかの一覧の語は、足しても別の画面の節に当たらない（「4列」を足して「階別4列」が別の画面の節に当たる、を起こさない） */
    const bad = [];
    for (const [w, s] of misses) {
      for (const q of V) {
        if (q[0] === w || !q[0].includes(w)) continue;
        const b = new Set(C.search(IDX, q[0], '', ALIAS).list.map((x) => x.sec));
        const a = C.search(IDX, q[0], '', extra).list.map((x) => x.sec).filter((x) => !b.has(x) && !secsOf(q).includes(x));
        if (a.length) bad.push([w, q[0], a[0]]);
      }
    }
    t('足した語を含むほかの一覧の語は、別の画面の節に当たらない', bad.length === 0, bad.slice(0, 3));
  }
  {
    /* 選ぶ道具を架空の回数で動かす（--apply なし・書かない） */
    const multi = V.find((p) => secsOf(p).filter((x) => SECS.has(x)).length > 1);
    const over = V.find((p) => { const ss = secsOf(p).filter((x) => SECS.has(x)); return ss.length === 1 && V.some((q) => q[0] !== p[0] && q[0].includes(p[0]) && !secsOf(q).includes(ss[0])); });
    const good = misses[0], good2 = misses[1];
    const hitAlone = V.find((p) => pickable(p) && C.search(IDX, p[0], '', ALIAS).list.length && !ALIAS.some((a) => a[0] === p[0]));
    const os = require('os'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'help-alias-pick-'));
    try {
      const rows = [multi, over, good, good2, hitAlone].filter(Boolean).map((p, i) => ({ v: C.vocabId(p[0]), n: 50 - i }));
      fs.writeFileSync(path.join(tmp, 'rows.json'), JSON.stringify(rows));
      fs.writeFileSync(path.join(tmp, 'skip.txt'), good2 ? C.vocabId(good2[0]) + '\n' : '');
      const out = JSON.parse(require('child_process').execFileSync('node', [path.join(ROOT, 'check', 'help-alias-pick.mjs'), '--rows', path.join(tmp, 'rows.json'), '--skip', path.join(tmp, 'skip.txt')], { cwd: ROOT, encoding: 'utf8' }));
      const why = (p) => { const v = C.vocabId(p[0]); const k = out.skipped.find((x) => x.v === v || x.w === p[0]); return k ? k.why : (out.picked.some((x) => x.v === v) ? 'picked' : ''); };
      t('選ぶ道具: 架空の材料がそろう（節が2つ以上の語・ほかの語を巻き込む語・見つからない語2つ・語だけなら見つかる語）', !!(multi && over && good && good2 && hitAlone));
      if (multi) t('選ぶ道具: 節のある画面が2つ以上の語は選ばない（multi-sec）', why(multi) === 'multi-sec', why(multi));
      if (over) t('選ぶ道具: 足すとほかの語を別の節へ巻き込む語は選ばない（overlap）', why(over) === 'overlap', why(over));
      if (good) t('選ぶ道具: 見つからない、節が1つの語は選ぶ', why(good) === 'picked', why(good));
      if (good2) t('選ぶ道具: 外す語のファイルに語の印で書いた語は選ばず、出す時も語を書かない（skip）',
        why(good2) === 'skip' && out.skipped.filter((x) => x.why === 'skip').every((x) => !('w' in x)), out.skipped);
      if (hitAlone) t('選ぶ道具: 語だけで探せば見つかる語も選ぶ（回数は長い言葉の中の語に付くため）', why(hitAlone) === 'picked', why(hitAlone));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
}

console.log('\n— F. メニューの送る部品 —');
const S = read('su-help-send.js');
function runSend(opt) {
  const store = Object.assign({}, opt.store || {});
  const calls = [];
  const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const win = {
    localStorage: ls, HelpFindCalc: C,
    SUAuth: { client: () => ({ auth: { getSession: async () => ({ data: { session: { u: 1 } } }) }, rpc: async (fn, a) => { calls.push([fn, a]); return (opt.reply || {})[fn]; } }) }
  };
  const box = { window: win, setTimeout: () => 0, setInterval: () => 0, Promise, JSON, Object, Math, String, Number, Date, Error, Array };
  vm.createContext(box);
  vm.runInContext(S.replace(/\(typeof window !== 'undefined' \? window : this\)\s*;?\s*$/, '(window);'), box);
  return { win, store, calls };
}
const flushAll = async () => { for (let i = 0; i < 6; i++) await new Promise((z) => setImmediate(z)); };
(async () => {
  const day = C.jstDay(Date.now()), vid = C.vocabId('ケアマネ一覧');
  {
    const w = {}; w[day + '|' + vid] = 2;
    const q = {}; q[day + '|miss|-'] = 2;
    const r = runSend({ store: { su_help_q: JSON.stringify(q), su_help_w: JSON.stringify(w) }, reply: { help_note: { data: { ok: true } }, help_miss_note: { data: { ok: true } } } });
    r.win.SUHelpSend.flush(); await flushAll();
    t('印 - の回数は help_note へ、語の印は help_miss_note へ送り、両方の控えが空になる',
      r.calls.map((c) => c[0]).join() === 'help_note,help_miss_note' && !('su_help_q' in r.store) && !('su_help_w' in r.store), [r.calls, r.store]);
    t('help_miss_note へ送る行は日・印・回数だけ', r.calls[1] && r.calls[1][1].p_items.every((e) => Object.keys(e).sort().join() === 'd,n,v' && VID.test(e.v)));
  }
  {
    const w = {}; w[day + '|' + vid] = 2;
    const r = runSend({ store: { su_help_w: JSON.stringify(w) }, reply: { help_miss_note: { error: { code: 'PGRST202' } } } });
    r.win.SUHelpSend.flush(); await flushAll();
    t('help_miss_note がまだ無い時（統合 0184 の前）は語の控えを残す', r.calls.length === 1 && JSON.parse(r.store.su_help_w)[day + '|' + vid] === 2, r.store);
  }
  {
    const w = {}; w[day + '|' + vid] = 1;
    const q = {}; q[day + '|hit|save'] = 1;
    const r = runSend({ store: { su_help_q: JSON.stringify(q), su_help_w: JSON.stringify(w) }, reply: { help_note: { error: { code: '42501' } }, help_miss_note: { data: { ok: true } } } });
    r.win.SUHelpSend.flush(); await flushAll();
    t('印の回数が送れなくても語の控えは送る（片方ずつ引く）', 'su_help_q' in r.store && !('su_help_w' in r.store), r.store);
  }

  console.log('\n— F2. 管理者の表（help-stats.js の語ごとの上位）—');
  {
    const box = { window: { HelpFindCalc: C }, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} }, Math, Number, String, Array, Object };
    vm.createContext(box);
    vm.runInContext(read('help-stats.js').replace(/^\(function \(\) \{/m, '(function () { var window = this.window || globalThis.window; var document = this.document;'), box);
    const sw = box.window.HelpStats.shapeWords;
    const vocab = [['ケアマネ一覧', ''], ['居室一覧', '']];
    const rows = [{ v: C.vocabId('居室一覧'), n: 2 }, { v: C.vocabId('ケアマネ一覧'), n: 5 }, { v: 'v-zzzz', n: 9 }, { v: '見本', n: 3 }];
    const out = sw({ ok: true, rows }, vocab);
    t('語は印から一覧を引いて出し、多い順に並べる（一覧に無い印・形の違う値は出さない）', out && out.map((x) => x.w + x.n).join() === 'ケアマネ一覧5,居室一覧2', out);
    t('10まで', sw({ ok: true, rows: Array.from({ length: 15 }, (_, i) => ({ v: C.vocabId('語' + i), n: i + 1 })) }, Array.from({ length: 15 }, (_, i) => ['語' + i, ''])).length === 10);
    t('答えが壊れている時は null', sw(null, vocab) === null && sw({ ok: false }, vocab) === null);
    t('写しの見比べの表は文字を textContent で入れ、関数 help_miss_top を同じ期間で読む', /rpc\('help_miss_top', \{ p_days: days \}\)/.test(read('help-stats.js')) && !/innerHTML/.test(read('help-stats.js')));
  }

  console.log('\n— G. 読み込みと公開 —');
  const pos = (s, f) => s.indexOf('src="' + f);
  t('help.html は help-find-calc → 一覧 → 言い換え → help-find の順に読む',
    pos(H, 'help-find-calc.js') > 0 && pos(H, 'help-find-calc.js') < pos(H, 'help-vocab.js') && pos(H, 'help-vocab.js') < pos(H, 'help-alias.js') && pos(H, 'help-alias.js') < pos(H, 'help-find.js'));
  const SC = read('shadow-check.html');
  t('写しの見比べは一覧を help-stats.js より前に読む', pos(SC, 'help-vocab.js') > 0 && pos(SC, 'help-vocab.js') < pos(SC, 'help-stats.js'));
  const GI = read('.gitignore');
  t('一覧・言い換え・作る道具・定期タスクの指示書は公開の許可リストにある',
    /^!\/help-vocab\.js$/m.test(GI) && /^!\/help-alias\.js$/m.test(GI));
  for (const f of ['help-vocab.js', 'help-alias.js']) t(f + ' は通信しない・innerHTML を使わない・console に出さない', !/fetch\(|XMLHttpRequest|innerHTML|console\./.test(read(f)));

  if (NG.length) console.log('\n落ちた確かめ:\n' + NG.join('\n'));
  console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
  process.exit(ng ? 1 : 0);
})();
