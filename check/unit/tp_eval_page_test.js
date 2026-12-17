/* tp_eval_page_test.js — 個別機能訓練計画書（training-plan.html）の「3か月ごとの評価の下書き」の窓を、画面の実物の処理を切り出して動かす（2026-12-17 本人指示）
   守ること:
     1 評価の日が近い方の最新の期だけ入口を出す（現場の端末・遠い・前の期では出さない）
     2 共通 DB の記録を読み、目標と並べて見立てを空けた下書きを出す。期間と件数を下に出す
     3 読めない（ログインなし・断り・口が無い・形が違う）時は「読めませんでした」と出し、0件と取り違えない
     4 遅れて届いた答え（別の方を開いた・窓を開き直した後）は捨てる
     5 見立てを選ぶまで確定できない。確定するとこの期のⅢ（changes）だけを書き、今ある保存の道を通る。文が入っているⅢは確かめてから置き換える
   ★名前・文はすべて架空。
     node check/unit/tp_eval_page_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(process.env.TP_HTML || path.join(ROOT, 'training-plan.html'), 'utf8');
const E_SRC = fs.readFileSync(path.join(ROOT, 'tp-eval-calc.js'), 'utf8');
const K_SRC = fs.readFileSync(path.join(ROOT, 'tp-kasan-calc.js'), 'utf8');
const h = src.indexOf('/* ═══════════ 3か月ごとの評価の下書き（2026-12-17 本人指示）═══════════');
const e = src.indexOf('/* ── 本人の様子（AIへの依頼のもと）── */', h);
if (h < 0 || e < 0) throw new Error('評価の下書きの処理が見つかりません');
const BLOCK = src.slice(h, e);

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

/* 小さな偽の DOM（textContent・value・子・hidden・disabled・classList だけ） */
function node(tag) {
  const n = {
    tag, children: [], textContent: '', value: '', hidden: false, disabled: false, id: '', attrs: {}, cls: new Set(), handlers: {},
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { this.children.splice(this.children.indexOf(c), 1); },
    get firstChild() { return this.children[0] || null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(k, f) { this.handlers[k] = f; },
    focus() {},
    querySelector() { return node('div'); },
    querySelectorAll() { return []; },
    classList: null
  };
  n.classList = { add: (c) => n.cls.add(c), remove: (c) => n.cls.delete(c), toggle: (c, on) => (on ? n.cls.add(c) : n.cls.delete(c)), contains: (c) => n.cls.has(c) };
  return n;
}
function allText(n) { return (n.textContent || '') + n.children.map(allText).join('|'); }
function find(n, pred) { if (pred(n)) return n; for (const c of n.children) { const r = find(c, pred); if (r) return r; } return null; }

function world(opts) {
  const o = opts || {};
  const ids = {};
  ['evalDraftBox', 'evalDraftNote', 'evTitle', 'evSub', 'evState', 'evGoals', 'evRec', 'evNotes', 'evText', 'evCount', 'evProblems', 'evConfirm', 'evClose', 'evFoot', 'evalPop', 'edName']
    .forEach((k) => { ids[k] = node(k === 'evText' ? 'textarea' : 'div'); });
  ids.edName.textContent = '見本 花子';
  const log = { toast: [], saved: 0, dirty: 0, rendered: 0, confirms: [], rpc: [] };
  const plan1 = { seq: 1, planDate: '2026-06-01', shortGoalFunction: '架空：前の期の目標' };
  const plan2 = { seq: 2, planDate: '2026-09-01', changes: o.changes || '', shortAchievement: '一部',
    shortGoalFunction: '架空：立ち上がりが安定する', shortGoalActivity: '架空：トイレまで歩く', longGoalParticipation: '架空：行事に参加する' };
  const ctx = {
    console: { log() { throw new Error('console に出した'); } },
    window: {}, document: { activeElement: null, createElement: (tg) => node(tg) }, Promise, setTimeout, clearTimeout, Math, Date, JSON, Object, Array, String, Number, RegExp, Error,
    s_: (v) => (v == null ? '' : String(v)),
    $: (id) => ids[id],
    el: (tag, cls, txt) => { const n = node(tag); if (cls) n.className = cls; if (txt != null) n.textContent = String(txt); return n; },
    clear: (n) => { n.children = []; },
    banner: (host, kind, text) => { const b = node('div'); b.kind = kind; b.textContent = text; host.appendChild(b); },
    toast: (m) => log.toast.push(m),
    todayYmd: () => o.today || '2026-11-25',
    isFieldDevice: () => !!o.field,
    batchBusy: () => false,
    withTimeout: (p) => p,
    tpHasLogin_: () => o.login !== false,
    tpAuthLoad_: () => Promise.resolve(),
    markDirty: () => { log.dirty++; },
    saveNow: () => { log.saved++; },
    renderEdit: () => { log.rendered++; },
    markEvalConfirmedIfNeeded: () => {},
    SUDialog: { confirm: (m) => { log.confirms.push(m); return Promise.resolve(o.yes !== false); } },
    IDX_OK: true,
    IDX: { rows: { '201': { kp: o.kp || [['2026-09-01', '2026-11-30', '2026-08-25', '2026-09-03', 1]], nextDue: '' } } },
    DOC: { plans: [plan1, plan2] },
    curMasterId: '201'
  };
  ctx.curPlan = () => ctx.DOC.plans[o.cur == null ? 1 : o.cur];
  ctx.tpHold_ = () => ({ doc: ctx.DOC, mid: ctx.curMasterId });
  ctx.tpSame_ = (hh) => !!hh && hh.doc === ctx.DOC && hh.mid === ctx.curMasterId;
  vm.createContext(ctx);
  vm.runInContext(E_SRC, ctx);
  vm.runInContext(K_SRC, ctx);
  ctx.TPEval = ctx.window.TPEval; ctx.TPKasan = ctx.window.TPKasan;
  ctx.window.SUAuth = { client: () => ({ rpc: (fn, args) => { log.rpc.push([fn, args]); return o.rpc ? o.rpc(fn, args) : Promise.resolve({ data: o.data, error: null }); } }) };
  vm.runInContext(BLOCK + '\nthis.__ev = function () { return EV; };', ctx);
  return { ctx, ids, log, plan2 };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const DATA = { ok: true,
  sessions: [{ d: '2026-09-02', min: 20, res: 'done', why: '', prog: '歩行' }, { d: '2026-09-09', min: null, res: 'cancelled', why: 'condition', prog: '歩行' }],
  notes: [{ d: '2026-09-02', t: '架空：笑顔で歩いた' }], att: { in: 8, absent: 1 } };

(async () => {
  console.log('\n— 1. 入口 —');
  let w = world({ data: DATA });
  w.ctx.renderEvalDraftBox();
  t('評価の日（11/30）まで5日の最新の期は入口を出す', w.ids.evalDraftBox.hidden === false && /11\/30（あと5日）/.test(w.ids.evalDraftNote.textContent), w.ids.evalDraftNote.textContent);
  w = world({ data: DATA, today: '2026-11-01' }); w.ctx.renderEvalDraftBox();
  t('29日前は出さない', w.ids.evalDraftBox.hidden === true);
  w = world({ data: DATA, field: true }); w.ctx.renderEvalDraftBox();
  t('現場の端末では出さない', w.ids.evalDraftBox.hidden === true);
  w = world({ data: DATA, cur: 0 }); w.ctx.renderEvalDraftBox();
  t('前の期では出さない', w.ids.evalDraftBox.hidden === true);
  w = world({ data: DATA, today: '2026-12-05' }); w.ctx.renderEvalDraftBox();
  t('過ぎた時は「過ぎています」', w.ids.evalDraftBox.hidden === false && /過ぎています/.test(w.ids.evalDraftNote.textContent));

  console.log('\n— 2. 下書き —');
  w = world({ data: DATA });
  w.ctx.openEvalPop();
  t('開いた時は読み込み中・確定は押せない', /読み込んでいます/.test(allText(w.ids.evState)) && w.ids.evConfirm.disabled === true);
  await tick();
  t('読む口は tp_eval_src・番号と期間（作成日〜評価の日と今日の早い方）だけ',
    JSON.stringify(w.log.rpc) === JSON.stringify([['tp_eval_src', { p_mid: '201', p_from: '2026-09-01', p_to: '2026-11-25' }]]), w.log.rpc);
  await tick(); await tick();
  t('見出しに氏名（画面だけ）', w.ids.evTitle.textContent === '見本 花子さんの評価の下書き');
  t('目標が3つ並び、見立ては空', w.ids.evGoals.children.length === 3 && w.ctx.__ev().goals.every((g) => g.look === ''));
  t('回数・決まった語・中止の理由・出欠', /実施の記録 2件（完了1・一部0・中止1）/.test(allText(w.ids.evRec)) && /内容の決まった語：歩行1回/.test(allText(w.ids.evRec)) &&
    /中止の理由：体調不良1/.test(allText(w.ids.evRec)) && /来た 8日・休み 1日/.test(allText(w.ids.evRec)), allText(w.ids.evRec));
  t('本人の様子を並べる', /9\/2　架空：笑顔で歩いた/.test(allText(w.ids.evNotes)));
  t('下書きの文は見立てを□で空ける・様子の文は写さない', /機能：□/.test(w.ids.evText.value) && w.ids.evText.value.indexOf('笑顔') < 0, w.ids.evText.value);
  t('下に期間と件数', w.ids.evFoot.textContent === '下書きに使った記録：2026/9/1〜2026/11/25（86日間）・実施の記録 2件（完了1・一部0・中止1）・機能訓練のようす 1件・出欠 来た8日・休み1日', w.ids.evFoot.textContent);

  console.log('\n— 5. 確定 —');
  w.ctx.confirmEvalPop(); await tick();
  t('見立てを選ぶまで確定できない（Ⅲは書かない）', /見立てを選んでいない目標/.test(w.ids.evProblems.textContent) && w.plan2.changes === '' && w.log.saved === 0);
  const sels = w.ids.evGoals.children.map((r) => find(r, (n) => n.tag === 'select'));
  ['近づいた', '変わらない', '近づいた'].forEach((v, i) => { sels[i].value = v; sels[i].handlers.change(); });
  t('選ぶと文が組み直る', /短期目標の機能：近づいた、活動：変わらない。長期目標の参加：近づいた。/.test(w.ids.evText.value), w.ids.evText.value);
  w.ctx.confirmEvalPop(); await tick(); await tick();
  t('確定するとこの期のⅢに入り、保存の道を通る', w.plan2.changes === w.plan2.changes.trim() && /^評価（9\/1〜11\/25・機能訓練1回・中止1回）。/.test(w.plan2.changes) && w.log.dirty === 1 && w.log.saved === 1 && w.log.rendered === 1, w.plan2.changes);
  t('達成度は書き換えない', w.plan2.shortAchievement === '一部');
  t('窓を閉じ、記録はメモリから捨てる', !w.ids.evalPop.cls.has('on') && w.ctx.__ev() === null && w.ids.evNotes.children.length === 0);
  t('文の入っていないⅢは確かめずに入れる', w.log.confirms.length === 0);

  w = world({ data: DATA, changes: '架空：前に書いた文', yes: false });
  w.ctx.openEvalPop(); await tick(); await tick();
  w.ids.evGoals.children.forEach((r) => { const s = find(r, (n) => n.tag === 'select'); s.value = '変わらない'; s.handlers.change(); });
  w.ctx.confirmEvalPop(); await tick(); await tick();
  t('文が入っているⅢは確かめ、断れば書かない', w.log.confirms.length === 1 && /もう文が入っています/.test(w.log.confirms[0]) && w.plan2.changes === '架空：前に書いた文' && w.log.saved === 0);

  console.log('\n— 3. 読めない時 —');
  w = world({ login: false });
  w.ctx.openEvalPop(); await tick(); await tick();
  t('ログインしていない: 読めませんでした・件数は数えていない', /ログインしていません/.test(allText(w.ids.evState)) && /件数は数えていません/.test(w.ids.evFoot.textContent) && w.log.rpc.length === 0);
  t('読めない時の文は記録の部分を書かない', /^評価（9\/1〜11\/25）。/.test(w.ids.evText.value), w.ids.evText.value);
  for (const [code, re] of [['42501', /このアカウントでは/], ['PGRST202', /準備がまだ/], ['XX000', /通信できませんでした/]]) {
    w = world({ rpc: () => Promise.resolve({ data: null, error: { code } }) });
    w.ctx.openEvalPop(); await tick(); await tick();
    t('断り ' + code + ' を職員の言葉で出す', re.test(allText(w.ids.evState)) && /読めませんでした/.test(w.ids.evFoot.textContent), allText(w.ids.evState));
  }
  w = world({ data: { ok: false, error: 'baddate' } });
  w.ctx.openEvalPop(); await tick(); await tick();
  t('形の違う答えは「記録の形が違います」で 0件にしない', /記録の形が違います/.test(allText(w.ids.evState)) && w.ids.evFoot.textContent.indexOf('0件') < 0);

  console.log('\n— 4. 遅れた答え —');
  let release;
  w = world({ rpc: () => new Promise((r) => { release = r; }) });
  w.ctx.openEvalPop(); await tick();
  w.ctx.DOC = { plans: w.ctx.DOC.plans.slice() };   /* 別の方を開いた（計画書が入れ替わった） */
  release({ data: DATA, error: null }); await tick(); await tick();
  t('別の方を開いた後に届いた答えは捨てる', w.ctx.__ev().readOk === false && w.ids.evNotes.children.every((n) => n.textContent.indexOf('笑顔') < 0));
  const rel = [];
  w = world({ rpc: () => new Promise((r) => { rel.push(r); }) });
  w.ctx.openEvalPop(); w.ctx.openEvalPop(); await tick(); await tick();
  rel[0]({ data: DATA, error: null }); await tick(); await tick();
  t('開き直した後は前の答えを捨てる', w.ctx.__ev().readOk === false);
  rel[1]({ data: DATA, error: null }); await tick(); await tick();
  t('今の答えは受け取る', w.ctx.__ev().readOk === true);

  console.log('\n— 6. 一覧の期と開いている期（2026-12-17 反証レビュー） —');
  w = world({ data: DATA, kp: [['2026-09-01', '2026-11-30', '', '2026-09-03', 1]] });
  w.ctx.renderEvalDraftBox();
  t('居宅訪問日が無い期も、評価の日は作成日ではなく本来の期限（11/30）で見る', w.ids.evalDraftBox.hidden === false && /11\/30（あと5日）/.test(w.ids.evalDraftNote.textContent), w.ids.evalDraftNote.textContent);
  w.ctx.openEvalPop(); await tick();
  t('その期の下書きの期間は作成日〜今日（1日だけにならない）', JSON.stringify(w.log.rpc[0][1]) === JSON.stringify({ p_mid: '201', p_from: '2026-09-01', p_to: '2026-11-25' }), w.log.rpc);
  w = world({ data: DATA, kp: [['2026-06-01', '2026-08-31', '2026-05-25', '2026-06-03', 1], ['2026-08-28', '2026-11-30', '2026-08-20', '2026-09-01', 1]] });
  w.ctx.renderEvalDraftBox();
  t('一覧の最新の期が開いている期（作成日 9/1）と違う時は入口を出さない（前の期の評価の日で作らない）', w.ids.evalDraftBox.hidden === true);
  w.ctx.openEvalPop();
  t('窓も開かず、読みに行かない', w.log.rpc.length === 0 && !w.ids.evalPop.cls.has('on') && /評価の日が一覧から読めません/.test(w.log.toast.join('')), w.log.toast);

  /* 加算の画面の評価の行（dueRowEl）は区画の外なので、文で確かめる */
  const dueRow = (src.match(/function dueRowEl[\s\S]*?\n}\n/) || [''])[0];
  t('加算の画面の［評価の下書き］も本来の評価の日（evEvalBy_）で近いかを見る（居宅訪問日が無い期の作成日では見ない）',
    /var eby = evEvalBy_\(it\.masterId\), nr = eby \? TPEval\.nearOf\(eby, todayYmd\(\)\) : null;/.test(dueRow) && !/TPEval\.nearOf\(it\.by/.test(dueRow) &&
    /openResident\(this\.getAttribute\('data-id'\), 'scr-edit'\)\.then\(function \(ok\) \{ if \(ok\) openEvalPop\(\); \}\)/.test(dueRow), dueRow.length);

  console.log('\n— 7. 確定の時の守り —');
  w = world({ data: DATA });
  w.ctx.openEvalPop(); await tick(); await tick(); await tick();
  w.ids.evGoals.children.map((r) => find(r, (n) => n.tag === 'select')).forEach((s) => { s.value = '変わらない'; s.handlers.change(); });
  w.ctx.DOC = { plans: w.ctx.DOC.plans.slice() };   /* 確定の前に別の方へ替わった */
  w.ctx.confirmEvalPop(); await tick(); await tick();
  t('確定の前に開いている方が替わったら、Ⅲに書かず保存もしない', w.plan2.changes === '' && w.log.saved === 0 && /期が変わりました/.test(w.log.toast.join('')), w.log.toast);

  console.log('\n' + (fail ? '✗' : '✓') + ' tp_eval_page_test: ' + pass + ' 合格 / ' + fail + ' 不合格');
  if (fail) process.exit(1);
})().catch((err) => { console.log('✗ 例外: ' + err.message); process.exit(1); });
