/* 使い方の「困っていることから探す」（help-find-calc.js・help-find.js・su-help-send.js・help-stats.js・su-app-gate.js の対処のボタン）の試験
 * （2026-12-06 本人指示）。架空データだけを使う。実行: node check/unit/help_find_test.js
 * 確かめること:
 *   A 言葉のまとまり: 依頼の言葉（保存できない・印刷が崩れる・ログインできない・送信待ちが消えない）と、全部の札の言葉が、
 *     本物の help.html の困りごと（各節の dt・dd と「どの画面でも出る断り」）に1件以上当たる。合わない言葉は0件
 *   B 中身なしで数える: 数える印は決まった形だけ（当たった＝まとまりの印か word・見つからなかった＝ -）。打った文字は印にも控えにも送る行にも入らない。
 *     控えの読み直し・足し方・送る行・引き方
 *   C 断りの文から飛ぶ住所: 決まった印と画面の形の時だけ受ける。覆い（su-app-gate.js）の理由と印の対応が calc と同じで、
 *     どの理由も「どの画面でも出る断り」の困りごとに当たる。覆いに「対処を見る（使い方）」があり、画面の名前（ファイル名）だけを渡す
 *   D メニューの送る部品（su-help-send.js）: ログインしている時だけ送り、送れた分だけ引く。関数が無い時・ログインしていない時は控えたまま
 *   E 管理者の表（help-stats.js）の形
 *   F 読み込みと公開: help.html・index.html・shadow-check.html が部品を読む。公開の許可リスト。innerHTML・console・住所への書き込みが無い */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const C = require(path.join(ROOT, 'help-find-calc.js'));
const H = read('help.html');
let ok = 0, ng = 0;
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); } }

/* help.html から help-find.js と同じ範囲で索引を作る（各 sec- の節の dl.hs-faq と details の dl.sup の dt・dd・sec-common） */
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
const RAW = buildIndex(H);
const IDX = C.prep(RAW);

console.log('\n— A. 言葉のまとまりと本物の困りごと —');
t('索引に困りごとが100件以上ある（全画面の3組＋くわしい方）', RAW.length >= 100, RAW.length);
t('「どの画面でも出る断り」の節が索引に入る', RAW.some((e) => e.sec === 'common'));
for (const q of ['保存できない', '印刷が崩れる', 'ログインできない', '送信待ちが消えない']) {
  const r = C.search(IDX, q, '');
  t('依頼の言葉「' + q + '」で1件以上見つかる', r.list.length >= 1, r.list.slice(0, 3));
}
t('画面の旧い名前「入居調整」で打つと、今の名前「入居申込・調整」でも探す（本人指示 2026-12-07）',
  C.termsOf('入居調整できない').some((x) => x.w === '入居申込調整' && x.own) && C.search(C.prep([{ sec: 'z', screen: 'z', title: '入居申込・調整の同期が止まる', text: '' }]), '入居調整', '').list.length === 1,
  C.termsOf('入居調整できない'));
t('「保存できない」はまとまり save に入り、画面の文「保存できたか確認できませんでした」の困りごとに当たる',
  C.topicsOf('保存できない')[0] === 'save' && C.search(IDX, '保存できない', '').list.some((x) => /保存できたか確認できませんでした/.test(x.title)));
t('「印刷が崩れる」は print・「ログインできない」は login・「送信待ちが消えない」は unsent',
  C.topicsOf('印刷が崩れる')[0] === 'print' && C.topicsOf('ログインできない')[0] === 'login' && C.topicsOf('送信待ちが消えない')[0] === 'unsent',
  [C.topicsOf('印刷が崩れる'), C.topicsOf('ログインできない'), C.topicsOf('送信待ちが消えない')]);
for (const tp of C.TOPICS) {
  t('札「' + tp.label + '」（' + tp.id + '）で1件以上見つかる', C.search(IDX, tp.label, '').list.length >= 1);
  t('札の印 ' + tp.id + ' は共通 DB の印の形', /^[a-z][a-z0-9-]{0,23}$/.test(tp.id));
}
t('印は重ならない', new Set(C.TOPICS.map((x) => x.id)).size === C.TOPICS.length);
t('全角・空白・括弧をそろえて探す（「 ＰＤＦ 」も「pdf」と同じ）', C.norm(' ＰＤＦ ') === 'pdf' && C.norm('「保存」 できない') === '保存できない');
t('終わりの言い回しを取る（保存できない→保存・送信待ちが消えない→送信待ちが消え）', C.stem('保存できない') === '保存' && C.stem('送信待ちが消えない') === '送信待ちが消え');
t('合わない言葉は0件', C.search(IDX, 'ぽぽぽぽぽ', '').list.length === 0);
t('1文字は探さない', C.search(IDX, '紙', '').list.length === 0 && C.termsOf('紙').length === 0);
{
  const r = C.search(IDX, '保存できない', 'resident-master');
  t('来た画面（from）の困りごとが先に並ぶ', r.list.length > 0 && r.list[0].sec === 'resident-master', r.list.slice(0, 2));
}

console.log('\n— B. 中身なしで数える —');
const NAME = '見本甲乙';   // 架空の氏名
{
  const k1 = C.countKey('保存できない', C.search(IDX, '保存できない', ''));
  const k2 = C.countKey(NAME, C.search(IDX, NAME, ''));
  const k3 = C.countKey(NAME + ' 保存', C.search(IDX, NAME + ' 保存', ''));
  t('当たった時はまとまりの印だけ（save）', JSON.stringify(k1) === '{"k":"hit","t":"save"}', k1);
  t('見つからなかった時は印 - だけ（打った氏名は入らない）', JSON.stringify(k2) === '{"k":"miss","t":"-"}', k2);
  t('氏名を混ぜて当たった時も印だけ', k3 && k3.t === 'save' && JSON.stringify(k3).indexOf('見本') < 0, k3);
  t('1文字・空は数えない', C.countKey('紙', { list: [] }) === null && C.countKey('', null) === null);
  const day = Date.UTC(2026, 11, 6, 3);   // 日本時間 2026-12-06 12:00
  let q = {};
  q = C.bump(q, k1, day); q = C.bump(q, k1, day); q = C.bump(q, k2, day); q = C.bump(q, k3, day);
  q = C.bump(q, { k: 'miss', t: NAME }, day);   // 形の違う印は足さない
  q = C.bump(q, { k: 'hit', t: NAME }, day);
  t('控えは日|種類|印 と回数だけ', JSON.stringify(q) === JSON.stringify({ '2026-12-06|hit|save': 3, '2026-12-06|miss|-': 1 }), q);
  t('控えにも送る行にも打った文字が無い', JSON.stringify(q).indexOf('見本') < 0 && JSON.stringify(C.items(q)).indexOf('見本') < 0);
  t('送る行の形 {k, t, d, n}', JSON.stringify(C.items(q)) === JSON.stringify([{ k: 'hit', t: 'save', d: '2026-12-06', n: 3 }, { k: 'miss', t: '-', d: '2026-12-06', n: 1 }]));
  const dirty = { '2026-12-06|hit|save': 2, '2026-12-06|miss|見本': 1, '2026-12-06|hit|Save': 1, '2026-12-07|hit|save': 1, '2026-11-20|hit|save': 1,
    '2026-12-05|hit|print': 1.5, '2026-12-05|hit|login': 0, 'x': 1, '2026-12-05|miss|-': 3 };
  t('読み直しは形の合う組だけ（氏名の印・大文字・先の日・古い日・回数の崩れを捨てる）',
    JSON.stringify(C.clean(dirty, day)) === JSON.stringify({ '2026-12-06|hit|save': 2, '2026-12-05|miss|-': 3 }), C.clean(dirty, day));
  t('配列・文字は空の控えにする', JSON.stringify(C.clean([1], day)) === '{}' && JSON.stringify(C.clean('x', day)) === '{}');
  t('送れた分だけ引く（増えた分は残る）', JSON.stringify(C.subtract({ '2026-12-06|hit|save': 5, '2026-12-06|miss|-': 1 }, [{ k: 'hit', t: 'save', d: '2026-12-06', n: 3 }, { k: 'miss', t: '-', d: '2026-12-06', n: 1 }]))
    === JSON.stringify({ '2026-12-06|hit|save': 2 }));
  let big = {};
  for (let i = 0; i < 170; i++) big['2026-12-06|hit|w' + i] = 1;
  big = C.clean(big, day);
  t('控えは150組まで（9日×まとまり13＋word・miss を入れられる）・送る行は50行まで', Object.keys(big).length === 150 && C.items(big).length === 50 && 150 >= 9 * (C.TOPICS.length + 2));
  t('150組の後は新しい組を足さない', Object.keys(C.bump(big, { k: 'hit', t: 'zz' }, day)).length === 150);
}
/* 当たりの強さ（反証レビュー） */
t('「できない」だけでは、どのまとまりにも当てない（平仮名だけの語で言い換えの中を探さない）', C.topicsOf('できない').length === 0 && C.topicsOf('ない').length === 0, C.topicsOf('できない'));
t('いちばん強く当たったまとまりを先に数える（保存できない→save が先）', C.topicsOf('保存できない')[0] === 'save' && C.countKey('保存できない', { list: [1], topics: C.topicsOf('保存できない') }).t === 'save');
t('札の言葉そのものは、その札のまとまりが先', C.TOPICS.every((tp) => C.topicsOf(tp.label)[0] === tp.id), C.TOPICS.map((tp) => [tp.label, C.topicsOf(tp.label)]));

console.log('\n— C. 断りの文から飛ぶ住所 —');
t('決まった印と画面だけを受ける', JSON.stringify(C.parseLink('?t=save&from=resident-master')) === '{"t":"save","from":"resident-master","why":""}'
  && JSON.stringify(C.parseLink('?t=open')) === '{"t":"open","from":"","why":""}');
for (const bad of ['', '?t=', '?t=nope', '?t=SAVE', '?t=save%3Cimg', '?t=<img src=x>', '?t=__proto__', '?t=constructor', '?tt=save', '?xt=save']) {
  t('受けない値 ' + JSON.stringify(bad), C.parseLink(bad) === null);
}
t('覆いの理由（why）は決まった7つと帯の理由だけ受け、ほかは捨てる', C.parseLink('?t=open&why=denied&from=kintai').why === 'denied' && C.parseLink('?t=login&why=loginband').why === 'loginband'
  && C.parseLink('?t=open&why=nope').why === '' && C.parseLink('?t=open&why=__proto__').why === '' && C.parseLink('?t=open&why=<x>').why === '');
t('画面の形でない from は捨てる', C.parseLink('?t=save&from=<x>').from === '' && C.parseLink('?t=save&from=Resident').from === '');
t('住所を作る: 画面のファイル名から .html を除いた値だけ', C.linkFor('open', '/care-tools/resident-master.html') === 'help.html?t=open&from=resident-master'
  && C.linkFor('nope', 'x.html') === 'help.html' && C.linkFor('save', '') === 'help.html?t=save');
const G = read('su-app-gate.js');
const ht = vm.runInNewContext('(' + ((/var HELP_TOPIC = (\{[^}]*\});/.exec(G) || [])[1] || '{}') + ')');
t('覆いの理由と印の対応が calc の GATE_TOPIC と同じ', JSON.stringify(ht) === JSON.stringify(C.GATE_TOPIC), ht);
const WHYS = [...G.matchAll(/^\s{4}(\w+): '/gm)].map((m) => m[1]).filter((w) => ['field', 'role', 'signedout', 'denied', 'error', 'mfa', 'unknown'].includes(w));
t('覆いの理由（7つ）が全部対応表にある', WHYS.length === 7 && WHYS.every((w) => ht[w]), WHYS);
for (const [why, tp] of Object.entries(C.GATE_TOPIC)) {
  const r = C.search(IDX, C.topicById(tp).label, 'no-such');
  t('覆いの理由 ' + why + ' → ' + tp + ' は「どの画面でも出る断り」の困りごとに当たる', r.list.some((x) => x.sec === 'common'));
}
t('覆いに「対処を見る（使い方）」があり、help.html?t= へ理由と画面の名前だけを渡す',
  /el\('a', 'sug-btn', '対処を見る（使い方）'\)/.test(G) && G.indexOf("hlp.href = BASE + 'help.html?t=' + (HELP_TOPIC[d.why] || 'open') + (HELP_TOPIC[d.why] ? '&why=' + d.why : '') + (nxh ? '&from=' + nxh.replace(/\\.html$/, '') : '');") > 0);
t('保存していない入力がある時は、覆いの案内と同じく別のタブで開く', G.indexOf("if (d.dirty) { hlp.target = '_blank'; hlp.rel = 'noopener'; }") > 0);
{
  /* 覆いの理由ごとの着き先（13画面×7理由で画面に依らず同じ）: 共通の節の決まった見出しで、覆いが出す文の言葉を含む（反証レビュー） */
  const WANT = { field: 'このページは開けません', role: 'このページは開けません', denied: '止められています', unknown: '決まりを読めませんでした',
    signedout: 'ログインしてください', mfa: '2段階認証を済ませてください', error: '確かめられませんでした' };
  const common = (/<section class="cd" id="sec-common"[\s\S]*?<\/section>/.exec(H) || [''])[0];
  t('理由→見出しの対応は覆いの7つの理由と同じ', JSON.stringify(Object.keys(C.GATE_DT).sort()) === JSON.stringify(Object.keys(WANT).sort()));
  for (const [why, id] of Object.entries(C.GATE_DT)) {
    const m = new RegExp('<dt id="' + id + '">([^<]*)</dt>').exec(common);
    t('理由 ' + why + ' → 共通の節の見出し ' + id + ' があり、文「' + WANT[why] + '」を含む', !!m && m[1].indexOf(WANT[why]) >= 0, m && m[1]);
    t('理由 ' + why + ' の文「' + WANT[why] + '」は覆い（su-app-gate.js）が実際に出す文', G.indexOf(WANT[why]) > 0);
  }
}
{
  /* 覆いを出す13画面は、その画面の節に「開けない」困りごとがあるか、無ければ共通の節へ移る（help-find.js）。画面の節がある */
  const gated = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && /<script src="su-app-gate\.js\?v=/.test(read(f)));
  t('覆いを出す画面が10以上ある', gated.length >= 10, gated);
  t('覆いを出す画面には、使い方に節がある（from の値で移れる）', gated.every((f) => H.indexOf('id="sec-' + f.replace(/\.html$/, '') + '"') > 0), gated.filter((f) => H.indexOf('id="sec-' + f.replace(/\.html$/, '') + '"') < 0));
}

console.log('\n— D. メニューの送る部品 —');
const S = read('su-help-send.js');
function runSend(opt) {
  const store = Object.assign({}, opt.store || {});
  const calls = [];
  const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const timers = [];
  const win = {
    localStorage: ls, HelpFindCalc: C,
    SUAuth: opt.noAuth ? undefined : { client: () => ({ auth: { getSession: async () => ({ data: { session: opt.signedOut ? null : { u: 1 } } }) }, rpc: async (fn, a) => { calls.push([fn, a]); return opt.reply; } }) }
  };
  const box = { window: win, setTimeout: (f) => { timers.push(f); return timers.length; }, setInterval: () => 0, Promise, JSON, Object, Math, String, Number, Date, Error, Array };
  vm.createContext(box);
  vm.runInContext(S.replace(/\(typeof window !== 'undefined' \? window : this\)\s*;?\s*$/, '(window);'), box);
  return { win, store, calls };
}
const today = C.jstDay(Date.now());
(async () => {
  {
    const q = {}; q[today + '|hit|save'] = 2; q[today + '|miss|-'] = 1;
    const r = runSend({ store: { su_help_q: JSON.stringify(q) }, reply: { data: { ok: true, kept: 2, dropped: 0 } } });
    r.win.SUHelpSend.flush(); await new Promise((z) => setImmediate(z)); await new Promise((z) => setImmediate(z));
    t('ログインしている時は help_note へ送り、送れた分を引く（控えが空になる）', r.calls.length === 1 && r.calls[0][0] === 'help_note' && r.calls[0][1].p_items.length === 2 && !('su_help_q' in r.store), [r.calls, r.store]);
    t('送る行は日・種類・印・回数だけ', r.calls[0] && r.calls[0][1].p_items.every((e) => Object.keys(e).sort().join() === 'd,k,n,t'));
    t('送り終わったら印（su_help_lock）を外す', !('su_help_lock' in r.store));
  }
  {
    const q = {}; q[today + '|hit|save'] = 2;
    const r = runSend({ store: { su_help_q: JSON.stringify(q) }, signedOut: true, reply: { data: { ok: true } } });
    r.win.SUHelpSend.flush(); await new Promise((z) => setImmediate(z)); await new Promise((z) => setImmediate(z));
    t('ログインしていない時は送らず控えたまま', r.calls.length === 0 && JSON.parse(r.store.su_help_q)[today + '|hit|save'] === 2);
  }
  {
    const q = {}; q[today + '|hit|save'] = 2;
    const r = runSend({ store: { su_help_q: JSON.stringify(q) }, reply: { error: { code: 'PGRST202' } } });
    r.win.SUHelpSend.flush(); await new Promise((z) => setImmediate(z)); await new Promise((z) => setImmediate(z));
    t('関数がまだ無い時は控えたまま', r.calls.length === 1 && JSON.parse(r.store.su_help_q)[today + '|hit|save'] === 2);
  }
  {
    const q = {}; q[today + '|hit|save'] = 2;
    const r = runSend({ store: { su_help_q: JSON.stringify(q), su_help_lock: 'other:' + Date.now() }, reply: { data: { ok: true } } });
    r.win.SUHelpSend.flush(); await new Promise((z) => setImmediate(z));
    t('別のタブが送っている間は送らない', r.calls.length === 0);
  }
  {
    const r = runSend({ noAuth: true, store: { su_help_q: '{}' } });
    let err = null; try { r.win.SUHelpSend.flush(); } catch (e) { err = e; }
    t('ログインの部品が無い時は何もしない（例外を出さない）', err === null);
  }
  t('送る部品はログインの部品を自分で読み込まない', !/su-auth\.js|supabase-js|createElement\('script'\)/.test(S));

  console.log('\n— E. 管理者の表 —');
  {
    const box = { window: {}, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} }, Math, Number, String, Array };
    box.window.HelpFindCalc = C;
    vm.createContext(box);
    vm.runInContext(read('help-stats.js').replace(/^\(function \(\) \{/m, '(function () { var window = this.window || globalThis.window; var document = this.document;'), box);
    const shape = box.window.HelpStats.shape;
    const v = shape({ ok: true, days: 30, from: '2026-11-07', to: '2026-12-06', rows: [{ kind: 'hit', topic: 'print', n: 2 }, { kind: 'miss', topic: '-', n: 3 }, { kind: 'hit', topic: 'save', n: 5 }, { kind: 'hit', topic: 'word', n: 1 }, { kind: 'hit', topic: 'zz', n: 1 }] });
    t('見つかった回数は多い順・見出しは札の言葉', v && v.hits.map((x) => x.label).slice(0, 2).join() === '保存できない,印刷が崩れる', v);
    t('合計と見つからなかった割合', v && v.all === 12 && v.hitN === 9 && v.miss === 3 && v.missRate === 25);
    t('知らない印は字のまま出さず伏せる・word は説明の文（反証レビュー）', v && !v.hits.some((x) => x.label === 'zz') && v.hits.some((x) => x.label === '（この版に無いまとまり）') && v.hits.some((x) => /まとまりに無い言葉/.test(x.label)));
    const v2 = shape({ ok: true, rows: [{ kind: 'hit', topic: 'zz', n: 2 }, { kind: 'hit', topic: 'yy', n: 3 }, { kind: 'hit', topic: 'save', n: 1 }] });
    t('知らない印が2つあっても1行にまとめる（回数は足す）', v2 && v2.hits.filter((x) => x.label === '（この版に無いまとまり）').length === 1 && v2.hits[0].n === 5 && v2.hitN === 6, v2);
    t('答えが崩れている時は null', shape(null) === null && shape({ ok: false }) === null && shape({ ok: true, rows: 'x' }) === null);
  }

  console.log('\n— F. 読み込みと公開 —');
  const GI = read('.gitignore');
  for (const f of ['help-find-calc.js', 'help-find.js', 'su-help-send.js', 'help-stats.js']) {
    t('公開の許可リストに ' + f, new RegExp('^!/' + f.replace('.', '\\.') + '$', 'm').test(GI));
    const src = read(f);
    t(f + ' は innerHTML・document.write・console・住所の書き換え（history）を使わない', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|console\.|history\.(push|replace)State/.test(src));
  }
  t('help.html は calc → help-find の順に読み、探す入口は「はじめて使う時」より上', H.indexOf('<script src="help-find-calc.js?v=') > 0 && H.indexOf('<script src="help-find-calc.js?v=') < H.indexOf('<script src="help-find.js?v=')
    && H.indexOf('id="hf-box"') > 0 && H.indexOf('id="hf-box"') < H.indexOf('id="h-start"'));
  t('探す入口は部品が読めるまで隠れている（hidden）・印刷しない', /<section class="cd" id="hf-box" aria-labelledby="h-find" hidden>/.test(H) && /@media print \{ #hf-box \{ display: none !important; \} \}/.test(H));
  t('入力欄は端末の自動の控え（autocomplete）を切る', /<input id="hf-q"[^>]*autocomplete="off"/.test(H));
  const F = read('help-find.js');
  /* 2026-12-08 本人の決定 1 で、見つからなかった言葉が決まった語の一覧の語を含む時だけ、その語の印を su_help_w に足すようにした（打った文字は書かない） */
  t('help-find.js が端末に書くのは su_help_q（印と回数）と su_help_w（一覧の語の印と回数）だけ',
    (F.match(/localStorage\.setItem\(/g) || []).length === 2 && /localStorage\.setItem\(QKEY, JSON\.stringify\(C\.bump\(/.test(F) && /var QKEY = 'su_help_q', WKEY = 'su_help_w'/.test(F)
    && /localStorage\.setItem\(WKEY, JSON\.stringify\(C\.bumpW\(cw, vid, /.test(F) && /var vid = C\.missWord\(q, window\.HelpVocab\);/.test(F));
  t('help-find.js は探す時に節の言い換え（window.HelpAlias）を渡す（足した言い換えが画面で効く配線）',
    /C\.search\(index, q, from, window\.HelpAlias\)/.test(F));
  t('help-find.js は通信しない', !/fetch\(|XMLHttpRequest|\.rpc\(|sendBeacon/.test(F));
  t('断りの文から来た時は数えない', /counted\[C\.norm\(tp\.label\)\] = 1;/.test(F));
  t('数えた言葉は組で持つ（A→B→A と戻っても A は1回・constructor なども数える）', /var counted = Object\.create\(null\);/.test(F) && /if \(!n \|\| counted\[n\]\) return;/.test(F));
  {
    /* ログインしていない端末の帯（su-login-band.js）から対処へ（反証レビュー） */
    const B = read('su-login-band.js');
    t('帯に「対処を見る（使い方）」があり、理由 loginband と画面の名前だけを渡す', B.indexOf("h.href = 'help.html?t=login&why=loginband' + (nx ? '&from=' + nx.replace(/\\.html$/, '') : '');") > 0 && B.indexOf("h.textContent = '対処を見る（使い方）';") > 0);
    const m = /<dt id="f-common-loginband">([^<]*)<\/dt>/.exec(H);
    t('帯の理由の見出しが共通の節にあり、帯の文を含む', !!m && C.whyDt('loginband') === 'f-common-loginband' && m[1].indexOf('ログインしていないため、入居者の情報を表示できません') >= 0 && B.indexOf('ログインしていないため、入居者の情報を表示できません') > 0);
    const banded = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && /su-login-band\.js\?v=/.test(read(f)));
    t('帯を出す画面は全部、使い方に節がある', banded.length >= 5 && banded.every((f) => H.indexOf('id="sec-' + f.replace(/\.html$/, '') + '"') > 0), banded);
  }
  const I = read('index.html');
  t('メニューは calc → 送る部品の順に読む', I.indexOf('<script src="help-find-calc.js?v=') > 0 && I.indexOf('<script src="help-find-calc.js?v=') < I.indexOf('<script src="su-help-send.js?v='));
  const SC = read('shadow-check.html');
  t('写しの見比べに「使い方で探した回数」の箱があり、calc → help-stats の順に読む', /id="hfs-box"/.test(SC) && SC.indexOf('<script src="help-find-calc.js?v=') < SC.indexOf('<script src="help-stats.js?v=') && SC.indexOf('<script src="help-find-calc.js?v=') > 0);

  console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
  process.exit(ng ? 1 : 0);
})();
