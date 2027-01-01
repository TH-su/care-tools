/* 入居申込・調整（admission-flow.html）：「控えのファイルから取り込む」の道の動きと文を固定する（2026-12-12・仕上げ番 段3「届く帯」の前）。
   帯の道を足す前に、今のファイルの道の確かめの処理を関数に出すので、出す前と後で同じ動き・同じ文であることをこの試験で確かめる。
   守りたいこと:
     1. 読めないファイル（JSON でない）は「読み込めませんでした（控えのファイルの形ではありません）」だけを出し、窓も統合もしない
     2. 案件の無いファイルは「案件が入っていないファイルです」だけを出す
     3. 窓の文は「ファイルの N件 を取り込みます。…いまの M件 は消えません…」のまま。キャンセルなら何も変えない
     4. OK なら、答えた時の台帳に対して統合（keepFilled）・送信待ちの印・描き直し・同期の窓を閉じる・「取り込みました（N件）」
     5. 控えのファイルの形（{db:{candidates}}）でも、台帳そのもの（{candidates}）でも読める
     6. ファイルを選ばなかった時は何もしない・選んだ欄は毎回空に戻す
   画面の実の処理（ファイルの選択の受け口と、そこから呼ぶ関数）を切り出して vm で動かす。実データなし（架空の案件だけ）。
   実行: node check/unit/admission_import_file_test.js（読む HTML は環境変数 ADM_HTML で差し替えられる） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML = process.env.ADM_HTML || path.join(__dirname, '..', '..', 'admission-flow.html');
const src = fs.readFileSync(HTML, 'utf8');
let ok = 0, ng = 0;
function t(name, cond, info) {
  if (cond) { ok++; process.stdout.write('  ✓ ' + name + '\n'); }
  else { ng++; process.stdout.write('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info)) + '\n'); }
}
function grabFrom(start) {
  let depth = 0, seen = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) { if (src[i] === '\\') i++; }
      continue;
    }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = (e < 0) ? src.length : e + 1; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = (e < 0) ? src.length : e; continue; }
    if (c === '{') { depth++; seen = true; }
    else if (c === '}') { depth--; if (seen && depth === 0) return i + 1; }
  }
  throw new Error('終わりが見つかりません');
}
/* 名前の関数（無ければ呼ばれた時だけ落ちる偽物＝出す前の HTML では呼ばれない） */
function grabFn(name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  if (start < 0) return 'function ' + name + '() { throw new Error("関数が見つかりません: ' + name + '"); }';
  return src.slice(start + 1, grabFrom(start));
}
/* ファイルの選択の受け口（無名の関数）を、addEventListener の呼び出しの文ごと切り出す */
function grabListener() {
  const key = "$('importFile').addEventListener('change', function () {";
  const start = src.indexOf(key);
  if (start < 0) throw new Error('ファイルの選択の受け口が見つかりません');
  const end = grabFrom(start + key.length - 1);
  return src.slice(start, end) + ');';
}
const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 10; i++) await tick(); }

const C = (id, name) => ({ id, name });
function mk(opt) {
  opt = opt || {};
  const log = { asked: [], toasts: [], merges: [], dirty: 0, renders: 0, closed: [], notes: [] };
  const answers = (opt.answers || []).slice();
  const el = { value: 'C:\\fakepath\\x.json', files: null, handler: null, addEventListener(ev, fn) { if (ev === 'change') this.handler = fn; } };
  const b = {
    Promise, String, Number, Object, Array, JSON,
    setTimeout, clearTimeout, undoHold_: () => { log.holds = (log.holds || 0) + 1; },
    $: (id) => (id === 'importFile' ? el : { addEventListener() {} }),
    FileReader: function () { this.result = null; this.onload = null; this.readAsText = (f) => { this.result = f.__text; const me = this; setTimeout(() => { if (me.onload) me.onload(); }, 0); }; },
    SUDialog: {
      confirm(m) {
        log.asked.push(String(m));
        const a = answers.length ? answers.shift() : false;
        return new Promise((res) => setTimeout(() => { if (opt.during) opt.during(b); res(a); }, 0));
      }
    },
    isObj: (o) => !!o && typeof o === 'object' && !Array.isArray(o),
    /* 台帳の形にそろえる偽物（案件の配列を写すだけ） */
    normalizeDb: (d) => ({ v: 1, updatedAt: 'x', candidates: (d && Array.isArray(d.candidates)) ? JSON.parse(JSON.stringify(d.candidates)) : [] }),
    mergeDb: (a, bb, o) => {
      log.merges.push({ local: a.candidates.map((c) => c.id), incoming: bb.candidates.map((c) => c.id), opt: o });
      const ids = {}; const out = a.candidates.slice();
      out.forEach((c) => { ids[c.id] = 1; });
      bb.candidates.forEach((c) => { if (!ids[c.id]) out.push(c); });
      return { v: 1, updatedAt: 'm', candidates: out };
    },
    markDirty: () => { log.dirty++; },
    renderAll: () => { log.renders++; },
    closeModal: (id) => { log.closed.push(id); },
    toast: (m) => { log.toasts.push(m); },
    afDlgNote_: (w) => { log.notes.push(w); },
    __el: el, __log: log
  };
  vm.createContext(b);
  vm.runInContext([
    'var DB = ' + JSON.stringify(opt.db || { v: 1, candidates: [C('c1', '甲野 一郎'), C('c2', '乙川 花子'), C('c3', '丙田 三郎')] }) + ';',
    grabFn('asObj'), grabFn('asArr'), grabFn('asStr'),
    grabFn('afIncoming_'), grabFn('afImportText_'),
    grabListener(),
    'this.db = function () { return DB; };',
    'this.setDb = function (d) { DB = d; };'
  ].join('\n'), b);
  return { b, log, el };
}
function pick(p, text) { p.el.files = text === null ? [] : [{ __text: text }]; p.el.value = 'C:\\fakepath\\x.json'; p.el.handler.call(p.el); }

async function run() {
  console.log('— 1・2. 読めない・空のファイル —');
  {
    const p = mk(); pick(p, '{これは JSON ではない'); await settle();
    t('1-1 読めないファイルは決まった文だけを出す（窓も統合もしない）', p.log.toasts.length === 1 && p.log.toasts[0] === '読み込めませんでした（控えのファイルの形ではありません）'
      && p.log.asked.length === 0 && p.log.merges.length === 0 && p.log.dirty === 0, p.log);
    t('1-2 選んだ欄は空に戻す（同じファイルをもう一度選べる）', p.el.value === '');
  }
  {
    const p = mk(); pick(p, JSON.stringify({ app: 'admission-flow', db: { candidates: [] } })); await settle();
    t('2-1 案件の無いファイルは「案件が入っていないファイルです」だけ', JSON.stringify(p.log.toasts) === JSON.stringify(['案件が入っていないファイルです']) && p.log.asked.length === 0 && p.log.merges.length === 0, p.log);
  }
  {
    const p = mk(); pick(p, null); await settle();
    t('6-1 ファイルを選ばなかった時は何もしない', p.log.toasts.length === 0 && p.log.asked.length === 0 && p.el.value === '', p.log);
  }

  console.log('— 3・4. 確かめの窓と統合 —');
  const FILE = JSON.stringify({ app: 'admission-flow', at: 'x', db: { candidates: [C('c2', '乙川 花子'), C('c9', '丁野 四郎')] } });
  {
    const p = mk({ answers: [false] }); pick(p, FILE); await settle();
    t('3-1 窓の文はファイルの件数・今の件数のまま', p.log.asked.length === 1 && p.log.asked[0] === 'ファイルの 2件 を取り込みます。\n\n置き換えではなく統合します（いまの 3件 は消えません）。よろしいですか？', p.log.asked);
    t('3-2 キャンセルなら何も変えない（統合・送信待ち・描き直し・知らせなし）', p.log.merges.length === 0 && p.log.dirty === 0 && p.log.renders === 0 && p.log.toasts.length === 0 && p.b.db().candidates.length === 3, p.log);
  }
  {
    const p = mk({ answers: [true] }); pick(p, FILE); await settle();
    const m = p.log.merges[0] || {};
    t('4-1 OK なら keepFilled で統合する（消した印を効かせない）', p.log.merges.length === 1 && m.opt && m.opt.keepFilled === true && JSON.stringify(m.incoming) === '["c2","c9"]', p.log.merges);
    t('4-2 送信待ちの印・描き直し・同期の窓を閉じる', p.log.dirty === 1 && p.log.renders === 1 && JSON.stringify(p.log.closed) === '["mk-sync"]', p.log);
    t('4-3 「取り込みました（統合した後の件数）」', JSON.stringify(p.log.toasts) === JSON.stringify(['取り込みました（4件）']) && p.b.db().candidates.length === 4, p.log.toasts);
  }
  {
    /* 窓の間に台帳が変わった（他の端末の分を読み直した）時は、答えた時の台帳に対して統合する */
    const p = mk({ answers: [true], during: (b) => b.setDb({ v: 1, candidates: [C('c1', '甲野 一郎'), C('c2', '乙川 花子'), C('c3', '丙田 三郎'), C('c5', '試験 五')] }) });
    pick(p, FILE); await settle();
    t('4-4 答えた時の台帳に対して統合する（窓の間に読み直した分も消さない）', JSON.stringify((p.log.merges[0] || {}).local) === '["c1","c2","c3","c5"]' && JSON.stringify(p.log.toasts) === JSON.stringify(['取り込みました（5件）']), p.log);
  }

  console.log('— 5. ファイルの形 —');
  {
    const p = mk({ answers: [true] }); pick(p, JSON.stringify({ candidates: [C('c7', '試験 六')] })); await settle();
    t('5-1 台帳そのもの（{candidates}）でも読める', p.log.asked.length === 1 && /^ファイルの 1件 を取り込みます。/.test(p.log.asked[0]) && JSON.stringify((p.log.merges[0] || {}).incoming) === '["c7"]', p.log);
  }
  {
    const p = mk({ answers: [true] }); pick(p, JSON.stringify({ db: { candidates: [C('c8', '試験 七')] }, candidates: [C('zz', '試験 八')] })); await settle();
    t('5-2 db があれば db の中を読む', JSON.stringify((p.log.merges[0] || {}).incoming) === '["c8"]', p.log.merges);
  }

  console.log('\n' + ok + ' 件成功 / ' + ng + ' 件失敗');
  process.exit(ng ? 1 : 0);
}
run().catch((e) => { process.stdout.write('試験そのものが落ちました: ' + (e && e.message) + '\n'); process.exit(1); });
